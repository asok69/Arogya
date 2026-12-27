import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { loginInput, recoverInput, setupInput } from "@shared/schemas.ts";
import { api, post } from "../api.ts";
import logo from "../assets/arogya-full-logo.svg";
import { useT, type Lang } from "../i18n.ts";
import { Button, Check, Field, Form, Notice, TextField, useForm, useMe, useSave } from "../ui.tsx";

interface LangProps { lang: Lang; setLang: (l: Lang) => void }
function Frame({ title, lang, setLang, children }: LangProps & { title: string; children: ReactNode }) {
  return <main className="grid min-h-dvh place-items-center p-4"><div className="card flex w-full max-w-md flex-col gap-5 p-6">
    <img src={logo} alt="Arogya" className="mx-auto h-16 w-auto max-w-full" /><h1 className="text-center text-2xl font-bold">{title}</h1>{children}
    <div className="text-center"><Button variant="quiet" lang={lang === "en" ? "ne" : "en"} onClick={() => setLang(lang === "en" ? "ne" : "en")}>{lang === "en" ? "नेपाली" : "English"}</Button></div></div></main>;
}
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const t = useT(), [ok, setOk] = useState(false);
  return <div className="flex flex-col gap-4"><p>{t("Write this recovery code on paper and keep it somewhere safe, away from this computer. It is the only way to set a new password if you forget yours.")}</p>
    <p className="rounded-control border border-line-strong bg-page p-4 text-center text-xl font-bold tracking-wider break-all" data-testid="recovery-code">{code}</p>
    <Check label={t("I have written it down")} checked={ok} onChange={setOk} /><Button variant="primary" disabled={!ok} onClick={onDone}>{t("Continue")}</Button></div>;
}
/** Shows the login page at once. Asking the server again from the old page would only show an error. */
export function useSignOut() {
  const client = useQueryClient(), navigate = useNavigate(), { config } = useMe();
  return async () => {
    try { await post("/logout"); } catch { await client.invalidateQueries({ queryKey: ["me"] }); return; }
    navigate("/", { replace: true });
    client.setQueryData(["me"], { state: "login", shopName: config.shop.name });
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
  };
}
const useRefresh = () => { const c = useQueryClient(); return () => void c.invalidateQueries({ queryKey: ["me"] }); };

export function Setup(p: LangProps) {
  const t = useT(), refresh = useRefresh(), [code, setCode] = useState(""), [mode, setMode] = useState<"new" | "restore">("new");
  const f = useForm({ name: "", username: "", password: "", again: "" });
  const save = useSave(async (b: unknown) => setCode((await api<{ recoveryCode: string }>("POST", "/setup", b)).recoveryCode), { form: f, keepPage: true }); // the code must stay on screen until it is written down
  if (code) return <Frame {...p} title={t("Your recovery code")}><RecoveryCode code={code} onDone={refresh} /></Frame>;
  if (mode === "restore") return <Frame {...p} title={t("Restore from a backup")}><RestoreForm url="/setup/restore" onDone={refresh} onCancel={() => setMode("new")} /></Frame>;
  return <Frame {...p} title={t("Set up your pharmacy")}><p className="text-center text-muted">{t("Create the owner account. Shop details and stock come next.")}</p>
    <Form label={t("Create owner account")} save={save} onSave={() => { const b = f.check(setupInput, f.v); if (b && f.v.password !== f.v.again) f.setErrors({ again: "match" }); else if (b) save.run(b); }}>
      <TextField label={t("Your name")} required value={f.v.name} onChange={f.set("name")} error={f.errors.name} autoComplete="name" /><TextField label={t("Username")} required value={f.v.username} onChange={f.set("username")} error={f.errors.username} autoComplete="username" autoCapitalize="none" />
      <TextField type="password" label={t("Password")} required value={f.v.password} onChange={f.set("password")} error={f.errors.password} hint={t("At least 8 characters")} autoComplete="new-password" /><TextField type="password" label={t("Confirm password")} required value={f.v.again} onChange={f.set("again")} error={f.errors.again} autoComplete="new-password" /></Form>
    <Button variant="quiet" onClick={() => setMode("restore")}>{t("I have a backup from another computer")}</Button></Frame>;
}
export function RestoreForm({ url, onDone, onCancel }: { url: string; onDone: () => void; onCancel: () => void }) {
  const t = useT(), [file, setFile] = useState<File | null>(null), f = useForm({ password: "", file: "" });
  const save = useSave(() => api("POST", url, file!, f.v.password ? { "x-backup-password": encodeURIComponent(f.v.password) } : {}), { form: f, onDone });
  return <Form label={t("Restore")} save={save} onCancel={onCancel} danger={url !== "/setup/restore"} onSave={() => (file ? save.run(undefined) : f.setErrors({ file: "required" }))}>
    <Field label={t("Backup file")} required error={f.errors.file}>{(a) => <input {...a} type="file" accept=".arogya-backup" className="input" onChange={(e) => { setFile(e.target.files?.[0] ?? null); f.setErrors({}); }} />}</Field>
    <TextField type="password" label={t("Backup password, if it has one")} value={f.v.password} onChange={f.set("password")} error={f.errors.password} autoComplete="off" /></Form>;
}

export function Login(p: LangProps & { shopName: string }) {
  const t = useT(), refresh = useRefresh(), [forgot, setForgot] = useState(false), f = useForm({ username: "", password: "" }), save = useSave((b: unknown) => post("/login", b), { form: f, onDone: refresh });
  if (forgot) return <Recover {...p} onBack={() => setForgot(false)} />;
  return <Frame {...p} title={p.shopName || t("Log in")}><Form label={t("Log in")} save={save} onSave={() => { const b = f.check(loginInput, f.v); if (b) save.run(b); }}>
    <TextField label={t("Username")} required value={f.v.username} onChange={f.set("username")} error={f.errors.username} autoComplete="username" autoCapitalize="none" autoFocus /><TextField type="password" label={t("Password")} required value={f.v.password} onChange={f.set("password")} error={f.errors.password} autoComplete="current-password" /></Form>
    <Button variant="quiet" onClick={() => setForgot(true)}>{t("Owner forgot the password")}</Button></Frame>;
}
function Recover({ onBack, ...p }: LangProps & { onBack: () => void }) {
  const t = useT(), [code, setCode] = useState(""), f = useForm({ username: "", code: "", password: "" });
  const save = useSave(async (b: unknown) => setCode((await post<{ recoveryCode: string }>("/recover", b)).recoveryCode), { form: f });
  if (code) return <Frame {...p} title={t("Your new recovery code")}><Notice>{t("Your password was changed. The old code no longer works.")}</Notice><RecoveryCode code={code} onDone={onBack} /></Frame>;
  return <Frame {...p} title={t("Set a new owner password")}><Form label={t("Change password")} save={save} onCancel={onBack} onSave={() => { const b = f.check(recoverInput, f.v); if (b) save.run(b); }}>
    <TextField label={t("Username")} required value={f.v.username} onChange={f.set("username")} error={f.errors.username} autoCapitalize="none" /><TextField label={t("Recovery code")} required value={f.v.code} onChange={f.set("code")} error={f.errors.code} autoComplete="off" />
    <TextField type="password" label={t("New password")} required value={f.v.password} onChange={f.set("password")} error={f.errors.password} hint={t("At least 8 characters")} autoComplete="new-password" /></Form></Frame>;
}
export function Lock() {
  const t = useT(), me = useMe(), refresh = useRefresh(), signOut = useSignOut(), f = useForm({ password: "" }), save = useSave((password: string) => post("/unlock", { password }), { onDone: refresh });
  return <div role="dialog" aria-modal="true" aria-labelledby="lock-title" className="fixed inset-0 z-60 grid place-items-center bg-page p-4"><div className="card flex w-full max-w-sm flex-col gap-4 p-6"><h1 id="lock-title" className="text-xl font-bold">{t("Screen locked")}</h1><p>{t("Unfinished work is kept. Enter the password for {name}.", { name: me.user.name })}</p>
    <Form label={t("Unlock")} save={save} onSave={() => (f.v.password ? save.run(f.v.password) : f.setErrors({ password: "required" }))}><TextField type="password" label={t("Password")} required autoFocus value={f.v.password} onChange={f.set("password")} error={f.errors.password} autoComplete="current-password" /></Form>
    <Button variant="quiet" onClick={signOut}>{t("Log in as another user")}</Button></div></div>;
}
