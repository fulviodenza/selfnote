import { useEffect, useReducer, useRef, useState } from "react";
import { Alert, AppState, Modal, ScrollView, Text, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { fromBase64, toBase64 } from "lib0/buffer";
import {
  VaultStore,
  vaultError,
  type VaultDetail,
  type VaultDocConnection,
  type VaultPage,
  type VaultView,
} from "@selfnote/core";
import { req } from "../api";
import { getSettings } from "../settings";
import { WebViewEditor, type EditorUser } from "../editor/WebViewEditor";
import { useTheme } from "../theme-context";
import { spacing } from "../theme";
import { Button, IconButton, Input, ListRow, ListSection, Row, Screen, ScreenHeader, useToast } from "../ui";

function newStore() {
  const { syncUrl, apiUrl } = getSettings();
  const prefix = "vault:" + apiUrl + ":";
  return new VaultStore({
    request: req,
    syncUrl,
    cache: {
      async get(k) {
        const data = await AsyncStorage.getItem(prefix + k);
        return data ? fromBase64(data) : null;
      },
      set: (k, bytes) => AsyncStorage.setItem(prefix + k, toBase64(bytes)),
      delete: (k) => AsyncStorage.removeItem(prefix + k),
    },
  });
}

const biometric = {
  requireAuthentication: true,
  authenticationPrompt: "Unlock Selfnote vaults",
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export function VaultTree({ user }: { user: EditorUser }) {
  const [s] = useState(newStore);
  const [, render] = useReducer((n: number) => n + 1, 0);
  const { type, colors, isDark } = useTheme();
  const toast = useToast();
  const [screen, setScreen] = useState<string | null>(null);
  const [page, setPage] = useState("");
  const [pass, setPass] = useState("");
  const [repeat, setRepeat] = useState("");
  const [key, setKey] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<VaultDetail>();
  const [closed, setClosed] = useState(new Set<string>());
  const generation = useRef(0);
  const unlocked = s.state === "unlocked";
  const v = screen ? s.vault(screen) : undefined;
  const p = v?.pages.find((x) => x.id === page && !x.trashed);
  const slot = "vault." + s.fingerprint?.replace(/ /g, "");
  const clear = () => {
    setPage("");
    setScreen(null);
    setPass("");
    setRepeat("");
    setKey("");
    setCode("");
    setName("");
    setEmail("");
    setDetail(undefined);
    setError("");
  };
  function lock() {
    generation.current++;
    s.lock();
    clear();
  }
  useEffect(() => {
    const off = s.subscribe(render);
    void s.load().catch(() => setError("Vaults unavailable"));
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") lock();
      else if (state === "active" && s.state === "unlocked") void s.refresh().catch(() => {});
    });
    const timer = setInterval(() => {
      if (s.state === "unlocked") void s.refresh().catch(() => {});
    }, 60000);
    return () => {
      generation.current++;
      off();
      sub.remove();
      clearInterval(timer);
      s.lock();
    };
  }, [s]);
  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    const start = generation.current;
    setBusy(true);
    setError("");
    try {
      await action();
      if (v && s.vault(v.id)) setDetail(await s.detail(v.id));
    } catch (e) {
      setError(vaultError(e));
    } finally {
      if (generation.current !== start || AppState.currentState === "background") lock();
      setBusy(false);
    }
  }
  function show(id: string, doc = "") {
    clear();
    setScreen(id);
    setPage(doc);
    if (id !== "home" && !doc) void run(async () => setDetail(await s.detail(id)));
  }
  const add = (vault: VaultView, parent: string | null) => show(vault.id, s.createPage(vault.id, parent));
  function toggle(id: string) {
    const next = new Set(closed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setClosed(next);
  }
  function tree(vault: VaultView, parent: string | null, depth: number): React.ReactNode {
    return vault.pages
      .filter((x) => !x.trashed && x.parent_id === parent)
      .sort((a, b) => a.position - b.position)
      .map((x) => {
        const children = vault.pages.some((y) => !y.trashed && y.parent_id === x.id);
        return (
          <View key={x.id}>
            <Row
              indent={Math.min(depth, 6)}
              onPress={() => show(vault.id, x.id)}
              trailing={
                vault.role !== "viewer" ? (
                  <IconButton icon="plus" label="Add child page" onPress={() => add(vault, x.id)} />
                ) : null
              }
            >
              {children && (
                <IconButton
                  icon={closed.has(x.id) ? "chevron-right" : "chevron-down"}
                  label="Toggle children"
                  onPress={() => toggle(x.id)}
                />
              )}
              <Text style={[type.rowTitle, { flex: 1 }]} numberOfLines={1}>
                {x.icon} {x.title || "Untitled"}
              </Text>
            </Row>
            {children && !closed.has(x.id) && tree(vault, x.id, depth + 1)}
          </View>
        );
      });
  }
  const credentials = (
    <>
      <Input
        label="Vault passphrase"
        secureTextEntry
        autoCapitalize="none"
        autoComplete="off"
        value={pass}
        onChangeText={setPass}
      />
      {(s.state === "none" || unlocked || !!key) && (
        <Input label="Repeat new passphrase" secureTextEntry value={repeat} onChangeText={setRepeat} />
      )}
      <Button
        label={
          unlocked ? "Change passphrase" : key ? "Recover" : s.state === "none" ? "Set up vaults" : "Unlock"
        }
        loading={busy}
        onPress={() =>
          run(async () => {
            if ((s.state === "none" || key || unlocked) && pass !== repeat)
              throw Error("Passphrases must match.");
            if (s.state === "none") setCode(await s.setup(pass));
            else if (unlocked) {
              await s.changePassphrase(pass);
              toast("Passphrase changed");
            } else {
              if (key) await s.recover(key, pass);
              else await s.unlock(pass);
              clear();
            }
            setPass("");
            setRepeat("");
          })
        }
      />
    </>
  );
  const back = () => {
    if (p) show(p.vault_id);
    else clear();
  };
  return (
    <ListSection title="Vaults">
      <ListRow
        icon={unlocked ? "settings" : "lock"}
        label={unlocked ? "Vault settings" : s.state === "none" ? "Set up vaults" : "Unlock vaults"}
        onPress={() => show("home")}
        chevron
      />
      {unlocked && (
        <>
          {s.vaults.map((x) => (
            <View key={x.id}>
              <Row
                onPress={() => show(x.id)}
                trailing={
                  x.ready && x.role !== "viewer" ? (
                    <IconButton icon="plus" label="New encrypted page" onPress={() => add(x, null)} />
                  ) : null
                }
              >
                <IconButton
                  icon={closed.has(x.id) ? "chevron-right" : "chevron-down"}
                  label="Toggle vault"
                  onPress={() => toggle(x.id)}
                />
                <Text style={[type.rowTitle, { flex: 1 }]}>{x.name}</Text>
              </Row>
              {!closed.has(x.id) && tree(x, null, 1)}
            </View>
          ))}
          <ListRow icon="lock" label="Lock vaults" onPress={lock} />
        </>
      )}
      {screen !== null && (
        <Modal onRequestClose={back}>
          <Screen>
            <ScreenHeader
              title={v?.name || "Vaults"}
              actions={
                <>
                  {p && v?.role !== "viewer" && (
                    <IconButton
                      icon="trash-2"
                      label="Trash page"
                      onPress={() =>
                        Alert.alert("Trash this page and its children?", undefined, [
                          { text: "Cancel" },
                          {
                            text: "Trash",
                            style: "destructive",
                            onPress: () => {
                              s.trashPage(p.vault_id, p.id);
                              back();
                            },
                          },
                        ])
                      }
                    />
                  )}
                  {unlocked && <IconButton icon="lock" label="Lock" onPress={lock} />}
                  <IconButton icon={p ? "arrow-left" : "x"} label="Back" onPress={back} />
                </>
              }
            />
            {error && <Text style={[type.meta, { color: colors.danger }]}>{error}</Text>}
            {v && p ? (
              <VaultBody
                key={p.id + v.role}
                s={s}
                p={p}
                user={user}
                dark={isDark}
                editable={v.role !== "viewer"}
              />
            ) : (
              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ padding: spacing.gutter, gap: spacing.md }}
              >
                {s.state === "loading" ? (
                  <Button label="Load vaults" onPress={() => run(() => s.load())} />
                ) : !unlocked ? (
                  <>
                    <Text style={type.meta}>
                      Use a separate passphrase of at least 12 characters. Keep your recovery key offline.
                    </Text>
                    {s.state === "locked" && (
                      <Input
                        secureTextEntry
                        label="Recovery key (only if you forgot your passphrase)"
                        value={key}
                        onChangeText={setKey}
                      />
                    )}
                    {credentials}
                    {s.state === "locked" && SecureStore.canUseBiometricAuthentication() && (
                      <Button
                        variant="secondary"
                        label="Unlock with biometrics"
                        onPress={() =>
                          run(async () => {
                            const secret = await SecureStore.getItemAsync(slot, biometric);
                            if (!secret)
                              throw Error(
                                "Unlock with your passphrase and enable biometrics in Vault settings first.",
                              );
                            await s.unlockWithDeviceSecret(secret);
                            clear();
                          })
                        }
                      />
                    )}
                  </>
                ) : code ? (
                  <>
                    <Text style={type.body}>
                      Store this recovery key offline. Losing both your passphrase and this key means losing
                      access.
                    </Text>
                    <Text selectable style={type.label}>
                      {code}
                    </Text>
                    <Button label="I saved the key" onPress={() => setCode("")} />
                  </>
                ) : v ? (
                  <>
                    <Text style={type.meta}>
                      {v.role} · {v.members} members · End-to-end encrypted
                    </Text>
                    {v.role !== "viewer" && (
                      <Button label="New encrypted page" disabled={!v.ready} onPress={() => add(v, null)} />
                    )}
                    {detail?.members.map((m) => (
                      <View key={m.user_id}>
                        <Text style={type.body}>
                          {m.email} · {m.role}
                        </Text>
                        <Text style={type.meta}>{m.fingerprint}</Text>
                        {v.role === "owner" && !m.you && (
                          <>
                            <Button
                              variant="ghost"
                              label={m.role === "viewer" ? "Make editor" : "Make viewer"}
                              onPress={() =>
                                run(() =>
                                  s.setRole(v.id, m.user_id, m.role === "viewer" ? "editor" : "viewer"),
                                )
                              }
                            />
                            <Button
                              variant="destructive"
                              label="Remove member"
                              onPress={() =>
                                Alert.alert(
                                  "Rotate keys and remove access?",
                                  "Downloaded copies cannot be recalled.",
                                  [
                                    { text: "Cancel" },
                                    {
                                      text: "Remove",
                                      style: "destructive",
                                      onPress: () => void run(() => s.removeMember(v.id, m.user_id)),
                                    },
                                  ],
                                )
                              }
                            />
                          </>
                        )}
                      </View>
                    ))}
                    {v.role === "owner" && (
                      <>
                        <Input
                          label="Invite account"
                          autoCapitalize="none"
                          keyboardType="email-address"
                          value={email}
                          onChangeText={setEmail}
                        />
                        {(["viewer", "editor"] as const).map((role) => (
                          <Button
                            key={role}
                            variant="secondary"
                            label={"Invite as " + role}
                            onPress={() =>
                              run(async () => {
                                await s.invite(v.id, email.trim(), role);
                                setEmail("");
                              })
                            }
                          />
                        ))}
                      </>
                    )}
                    {v.role !== "viewer" &&
                      v.pages
                        .filter((x) => x.trashed)
                        .map((x) => (
                          <Button
                            key={x.id}
                            variant="secondary"
                            label={"Restore " + (x.title || "Untitled")}
                            onPress={() => s.restorePage(v.id, x.id)}
                          />
                        ))}
                  </>
                ) : (
                  <>
                    <Input label="New vault name" value={name} onChangeText={setName} />
                    <Button
                      label="Create vault"
                      disabled={!name.trim()}
                      onPress={() =>
                        run(async () => {
                          await s.createVault(name);
                          clear();
                        })
                      }
                    />
                    <Text style={type.meta}>Fingerprint · {s.fingerprint}</Text>
                    {SecureStore.canUseBiometricAuthentication() && (
                      <>
                        <Button
                          label="Enable biometric unlock"
                          variant="secondary"
                          onPress={() =>
                            run(async () => {
                              await SecureStore.setItemAsync(slot, s.deviceSecret(), biometric);
                              toast("Biometric unlock enabled");
                            })
                          }
                        />
                        <Button
                          label="Forget biometric unlock"
                          variant="ghost"
                          onPress={() =>
                            run(async () => {
                              await SecureStore.deleteItemAsync(slot);
                              toast("Device key removed");
                            })
                          }
                        />
                      </>
                    )}
                    {credentials}
                    <Button
                      label="Replace recovery key"
                      variant="secondary"
                      onPress={() =>
                        Alert.alert("Invalidate the old recovery key?", undefined, [
                          { text: "Cancel" },
                          {
                            text: "Replace",
                            onPress: () => void run(async () => setCode(await s.renewRecoveryKey())),
                          },
                        ])
                      }
                    />
                  </>
                )}
              </ScrollView>
            )}
          </Screen>
        </Modal>
      )}
    </ListSection>
  );
}

function VaultBody({
  s,
  p,
  user,
  dark,
  editable,
}: {
  s: VaultStore;
  p: VaultPage;
  user: EditorUser;
  dark: boolean;
  editable: boolean;
}) {
  const [conn, setConn] = useState<VaultDocConnection>();
  useEffect(() => {
    const c = s.openDoc(p.vault_id, p.id);
    let active = true;
    void c.whenLoaded.then(() => {
      if (active) setConn(c);
    });
    return () => {
      active = false;
      s.releaseDoc(p.vault_id, c);
      c.destroy();
    };
  }, [s, p.id, p.vault_id]);
  return conn ? (
    <WebViewEditor
      encrypted
      connection={conn}
      user={user}
      editable={editable}
      docId={p.id}
      workspaceId={p.vault_id}
      theme={dark ? "dark" : "light"}
      page={{
        title: p.title,
        icon: p.icon,
        canRename: editable,
        labels: [],
        addLabel: false,
        task: [],
        makeTask: null,
      }}
      onTitleChange={(title) => {
        if (editable && s.vault(p.vault_id)) s.updatePage(p.vault_id, p.id, { title });
      }}
    />
  ) : null;
}
