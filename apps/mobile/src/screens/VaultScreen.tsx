import { useEffect, useReducer, useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput } from "react-native";
import { VaultPanel, vaultLabel } from "@selfnote/core";
import { req } from "../api";
import { useTheme } from "../theme-context";
import { spacing } from "../theme";
import { Button, Input, Screen, ScreenHeader } from "../ui";

export function VaultScreen({ onClose }: { onClose: () => void }) {
  const { colors, type } = useTheme();
  const [, render] = useReducer((n: number) => n + 1, 0);
  const [p] = useState(() => new VaultPanel(req, render));
  const { current, contents, members, dirty } = p.session;
  useEffect(() => {
    void p.reload();
    return p.watch();
  }, [p]);

  const confirm = (title: string, action: () => void) => Alert.alert(title, undefined, [
    { text: "Cancel", style: "cancel" },
    { text: "Discard", style: "destructive", onPress: action },
  ]);
  const leave = (action: () => void) => {
    if (p.busy) return;
    if (dirty) confirm("Discard unsaved vault edits?", action);
    else action();
  };
  const field = (key: "name" | "password" | "confirmation" | "email", label: string) => (
    <Input label={label} editable={!p.busy} autoCorrect={false} autoCapitalize="none"
      autoComplete="off" secureTextEntry={key === "password" || key === "confirmation"}
      value={p[key]} onChangeText={(text) => { p[key] = text; render(); }} />
  );
  return (
    <Modal onRequestClose={() => leave(onClose)}>
      <Screen>
        <ScreenHeader title="Vaults" actions={
          <Button variant="ghost" label="Close" disabled={p.busy} onPress={() => leave(onClose)} />
        } />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.gutter, gap: spacing.md }}>
            {!!p.error && <Text accessibilityRole="alert" style={[type.body, { color: colors.danger }]}>{p.error}</Text>}
            {p.busy && <Text style={type.meta}>Working…</Text>}
            {!current || !contents ? <>
              {p.vaults.map((v) => (
                <Button key={v.id} label={vaultLabel(v)} disabled={p.busy}
                  variant={p.selected?.id === v.id ? "primary" : "secondary"} onPress={() => p.select(v)} />
              ))}
              <Button variant="secondary" label="New vault" disabled={p.busy} onPress={() => p.select()} />
              <Button variant="ghost" label="Refresh" disabled={p.busy} onPress={p.reload} />
              <Text style={type.meta}>Vault names, titles and text are encrypted on this device. Keep your separate password safe. Selfnote cannot recover it.</Text>
              {!p.selected && field("name", "Vault name")}
              {field("password", "Vault password · 12+ characters")}
              {!p.selected && field("confirmation", "Confirm password")}
              <Button label={p.selected ? "Unlock" : "Create encrypted vault"} disabled={p.busy} onPress={p.unlock} />
            </> : <>
              <Text style={type.body}>{contents.name}</Text>
              <Text style={type.meta}>{vaultLabel(current)} · {dirty ? "Unsaved" : "Saved · v" + current.revision}</Text>
              <Button variant="secondary" label="Lock" disabled={p.busy} onPress={() => leave(p.reload)} />
              {contents.notes.map((n, i) => (
                <Button key={i} label={n.title || "Untitled"} disabled={p.busy}
                  variant={p.index === i ? "primary" : "secondary"} onPress={() => { p.index = i; render(); }} />
              ))}
              <Button variant="ghost" label="New note" disabled={p.busy} onPress={() => p.addNote()} />
              {p.note && <>
                <Input label="Note title" editable={!p.busy} autoCorrect={false} spellCheck={false}
                  value={p.note.title} onChangeText={(value) => p.edit("title", value)} />
                <TextInput multiline accessibilityLabel="Note text" textAlignVertical="top"
                  autoCorrect={false} spellCheck={false} editable={!p.busy}
                  style={[type.body, { minHeight: 180, backgroundColor: colors.raised, padding: spacing.md }]}
                  value={p.note.body} onChangeText={(value) => p.edit("body", value)} />
                <Button variant="destructive" label="Delete note" disabled={p.busy}
                  onPress={() => confirm("Delete note on next save?", () => p.deleteNote())} />
              </>}
              <Button label="Save & sync" disabled={p.busy || !dirty || !!p.remove} onPress={p.save} />
              {current.owned && <>
                <Text style={type.label}>Manage access</Text>
                <Text style={type.meta}>Invite an existing account to read and edit every note. Send the password separately over a secure channel.</Text>
                {members.map((m) => (
                  <Button key={m} label={"Remove " + m} variant="destructive" disabled={p.busy}
                    onPress={() => { p.remove = m; p.confirmation = p.password = ""; render(); }} />
                ))}
                {p.remove ? <>
                  <Text style={type.meta}>Remove {p.remove} and save with a new password. Give it only to remaining members. Earlier copies cannot be recalled.</Text>
                  {field("password", "New vault password")}
                  {field("confirmation", "Confirm new password")}
                  <Button label="Cancel" disabled={p.busy} variant="secondary"
                    onPress={() => { p.remove = p.password = p.confirmation = ""; render(); }} />
                  <Button label="Remove & rotate password" disabled={p.busy} variant="destructive" onPress={p.save} />
                </> : <>
                  {field("email", "Account email")}
                  <Button label="Grant access" disabled={!p.email.trim() || p.busy} onPress={p.invite} />
                </>}
              </>}
            </>}
          </ScrollView>
        </KeyboardAvoidingView>
      </Screen>
    </Modal>
  );
}
