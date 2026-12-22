import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Send } from "lucide-react";
import { toast } from "sonner";
import {
  markInboxRead,
  refreshInbox,
  sendToAdmin,
  useInbox,
} from "@/lib/inbox";

export const Route = createFileRoute("/messages")({
  component: MessagesPage,
});

const when = (t: number) =>
  new Date(t).toLocaleString("es-ES", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

function MessagesPage() {
  const messages = useInbox((s) => s.messages);
  const loaded = useInbox((s) => s.loaded);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void refreshInbox().then(() => markInboxRead());
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
    // si llega algo mientras está abierta, se marca como leído
    void markInboxRead();
  }, [messages.length]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await sendToAdmin(body);
      setText("");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo enviar el mensaje.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sp-stats sp-msgs px-6 pb-8 pt-3">
      <h1 className="text-3xl font-bold tracking-tight">Mensajes</h1>
      <p className="sp-stats-sub">
        Aquí te escribe quien administra NIVU Music. Si necesitas algo, también
        puedes escribirle tú.
      </p>
      <div className="sp-msgs-list" role="log" aria-live="polite">
        {loaded && messages.length === 0 && (
          <p className="sp-stats-empty">Todavía no hay mensajes.</p>
        )}
        {messages.map((m) => (
          <div className={"sp-msg is-" + m.from} key={m.id}>
            {m.from === "admin" && (
              <small>{m.all ? "Aviso de NIVU Music" : "NIVU Music"}</small>
            )}
            <p>{m.body}</p>
            <time>{when(m.t)}</time>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="sp-msgs-form" onSubmit={(e) => void send(e)}>
        <textarea
          aria-label="Escribe un mensaje"
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Escribe un mensaje…"
          rows={1}
          value={text}
        />
        <button
          aria-label="Enviar"
          className="sp-chip is-on"
          disabled={busy || !text.trim()}
          type="submit"
        >
          <Send />
        </button>
      </form>
    </div>
  );
}
