import { useState } from "react";
import { Copy, Users, X } from "lucide-react";
import { toast } from "sonner";
import {
  createParty,
  joinParty,
  leaveParty,
  partyLink,
  useParty,
} from "@/lib/party";
import { copyToClipboard } from "@/lib/clipboard";

/** Diálogo de «Escuchar juntos»: crear una sesión, unirse con un código o salir. */
export function SpPartyDialog() {
  const open = useParty((s) => s.open);
  const setOpen = useParty((s) => s.setOpen);
  const code = useParty((s) => s.code);
  const members = useParty((s) => s.members);
  const [input, setInput] = useState("");
  if (!open) return null;
  const copy = async (text: string, msg: string) => {
    if (await copyToClipboard(text)) toast.success(msg);
    else toast.error("No se pudo copiar");
  };
  return (
    <div className="party-root" role="dialog" aria-label="Escuchar juntos">
      <button
        type="button"
        className="party-scrim"
        aria-label="Cerrar"
        onClick={() => setOpen(false)}
      />
      <div className="party-sheet">
        <header>
          <b>
            <Users /> Escuchar juntos
          </b>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setOpen(false)}
          >
            <X />
          </button>
        </header>
        {code ? (
          <>
            <p>
              Comparte este código o el enlace. Todos oís lo mismo a la vez.
            </p>
            <div className="party-code">{code}</div>
            <div className="party-row">
              <button
                type="button"
                onClick={() => void copy(partyLink(code), "Enlace copiado")}
              >
                <Copy /> Copiar enlace
              </button>
              <button
                type="button"
                onClick={() => void copy(code, "Código copiado")}
              >
                <Copy /> Copiar código
              </button>
            </div>
            <p className="party-members">
              {members.length > 0
                ? `Conectados: ${members.join(", ")}`
                : "Esperando a que se una alguien…"}
            </p>
            <button type="button" className="party-leave" onClick={leaveParty}>
              Salir de la sesión
            </button>
          </>
        ) : (
          <>
            <p>
              Crea una sesión e invita a alguien, o únete con el código que te
              hayan pasado.
            </p>
            <button
              type="button"
              className="party-main"
              onClick={() => void createParty()}
            >
              Crear una sesión
            </button>
            <form
              className="party-join"
              onSubmit={(e) => {
                e.preventDefault();
                void joinParty(input).then((ok) => ok && setInput(""));
              }}
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value.toUpperCase())}
                placeholder="CÓDIGO"
                maxLength={5}
                autoCapitalize="characters"
                autoComplete="off"
                aria-label="Código de la sesión"
              />
              <button type="submit" disabled={input.trim().length !== 5}>
                Unirme
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
