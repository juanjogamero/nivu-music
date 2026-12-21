import { useEffect, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { SearchIcon } from "lucide-react";

/** Buscador de la cabecera (versión web): lleva a /search?q=… */
export function HeaderSearch() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
        ref.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = value.trim();
    if (!q) return;
    void router.navigate({ to: "/search", search: { q } });
    ref.current?.blur();
  };

  return (
    <form className="wave-search" role="search" onSubmit={submit}>
      <SearchIcon aria-hidden />
      <input
        ref={ref}
        type="search"
        enterKeyHint="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="¿Qué quieres escuchar?"
        aria-label="Buscar"
      />
      <kbd>Ctrl K</kbd>
    </form>
  );
}
