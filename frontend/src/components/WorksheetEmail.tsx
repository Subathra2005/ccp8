import { useId, useState, type FormEvent } from "react";
import { api } from "../api";

export default function WorksheetEmail({ path, reviewId, disabled, onSending }: {
  path: string;
  reviewId: string;
  disabled: boolean;
  onSending: (sending: boolean) => void;
}) {
  const field = useId();
  const [recipient, setRecipient] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || sending) return;
    const address = recipient.trim();
    setSending(true);
    onSending(true);
    setError("");
    setStatus("");
    try {
      await api(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: address, reviewId }),
      });
      setStatus(`Worksheet sent to ${address}.`);
      setRecipient("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not send worksheet.");
    } finally {
      setSending(false);
      onSending(false);
    }
  }

  return (
    <form className="border-top mt-4 pt-3" onSubmit={send}>
      <h4 className="h5">Email worksheet</h4>
      <label className="form-label" htmlFor={field}>Student email address</label>
      <div className="d-flex flex-wrap gap-2">
        <input className="form-control w-auto" id={field} type="email" value={recipient}
          onChange={event => { setRecipient(event.target.value); setStatus(""); setError(""); }}
          required maxLength={254} disabled={disabled || sending} />
        <button className="btn btn-primary" disabled={disabled || sending}>
          {sending ? "Sending…" : "Send worksheet"}
        </button>
      </div>
      {status && <p className="text-success mt-2" role="status">{status}</p>}
      {error && <p className="alert alert-danger mt-2" role="alert">{error}</p>}
    </form>
  );
}
