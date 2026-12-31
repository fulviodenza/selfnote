use super::{chat_messages_json, http_client, ChatMessage};
use crate::error::ApiResult;
use anyhow::{bail, Context};
use serde_json::{json, Value};
use tokio::sync::mpsc;

// Use the same event stream for live Assist and for callers that need the full text.
pub(super) async fn openai_chat(
    model: &str,
    system: &str,
    messages: &[ChatMessage],
    tx: Option<&mpsc::Sender<String>>,
) -> ApiResult<String> {
    let key = std::env::var("OPENAI_API_KEY").context("missing OpenAI key")?;
    let mut response = http_client()?
        .post("https://api.openai.com/v1/responses")
        .bearer_auth(key.trim())
        .json(&json!({
            "model": model,
            "input": chat_messages_json(messages),
            "instructions": system,
            "max_output_tokens": 4096,
            "store": false,
            "stream": true,
        }))
        .send()
        .await
        .context("OpenAI request failed")?
        .error_for_status()
        .context("OpenAI rejected the request")?;

    let mut reply = Reply::default();
    while let Some(bytes) = response.chunk().await.context("OpenAI stream failed")? {
        if reply.push(&bytes, tx).await? {
            return Ok(reply.text);
        }
    }
    Err(anyhow::anyhow!("OpenAI stream ended before completion").into())
}

#[derive(Default)]
struct Reply {
    pending: Vec<u8>,
    text: String,
}

impl Reply {
    // Network chunks can split a UTF-8 character or contain several SSE events.
    async fn push(
        &mut self,
        bytes: &[u8],
        tx: Option<&mpsc::Sender<String>>,
    ) -> anyhow::Result<bool> {
        for line in bytes.split_inclusive(|b| *b == b'\n') {
            self.pending.extend_from_slice(line);
            if !line.ends_with(b"\n") {
                continue;
            }
            let line = std::mem::take(&mut self.pending);
            let Some(data) = line.strip_prefix(b"data:") else {
                continue;
            };
            let event: Value = serde_json::from_slice(data).context("invalid OpenAI event")?;
            match event["type"].as_str() {
                Some("response.output_text.delta") => {
                    let delta = event["delta"].as_str().context("missing OpenAI text")?;
                    self.text.push_str(delta);
                    if let Some(tx) = tx {
                        tx.send(delta.to_owned())
                            .await
                            .context("Assist disconnected")?;
                    }
                }
                Some("response.completed") if !self.text.trim().is_empty() => return Ok(true),
                Some(
                    "response.completed" | "response.failed" | "error" | "response.incomplete",
                ) => {
                    bail!("OpenAI did not return a complete answer")
                }
                _ => {}
            }
        }
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn preserves_split_utf8_and_forwards_only_deltas() {
        let (tx, mut rx) = mpsc::channel(4);
        let mut reply = Reply::default();
        let data = "event: response.output_text.delta\r\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"caffè\"}\r\n\r\n";
        for byte in data.as_bytes() {
            assert!(!reply.push(&[*byte], Some(&tx)).await.unwrap());
        }
        assert_eq!(rx.recv().await.unwrap(), "caffè");
        assert!(reply.push(b"data: {\"type\":\"response.output_text.done\"}\n\ndata: {\"type\":\"response.completed\"}\n\n", Some(&tx)).await.unwrap());
        assert_eq!(reply.text, "caffè");
        assert!(rx.try_recv().is_err());
    }

    #[tokio::test]
    async fn rejects_partial_replies() {
        let mut reply = Reply::default();
        assert!(reply.push(b"data: {\"type\":\"response.output_text.delta\",\"delta\":\"a\"}\n\ndata: {\"type\":\"response.incomplete\"}\n", None).await.is_err());
    }
}
