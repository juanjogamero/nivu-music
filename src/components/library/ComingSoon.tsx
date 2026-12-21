import { useEffect, useRef } from "react";

export function ComingSoon() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Animación sutil de partículas en canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;

    const particles = Array.from({ length: 18 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: Math.random() * 1.5 + 0.5,
      speed: Math.random() * 0.3 + 0.1,
      opacity: Math.random() * 0.4 + 0.1,
    }));

    let frame: number;
    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(201, 168, 76, ${p.opacity})`;
        ctx.fill();
        p.y -= p.speed;
        if (p.y < -4) {
          p.y = canvas.height + 4;
          p.x = Math.random() * canvas.width;
        }
      });
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "60vh",
        padding: "2rem 1.5rem",
        overflow: "hidden",
        background: "transparent",
      }}
    >
      {/* Canvas de partículas */}
      <canvas
        ref={canvasRef}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
        }}
      />

      {/* Círculo de resplandor dorado central */}
      <div
        style={{
          position: "absolute",
          width: 260,
          height: 260,
          borderRadius: "50%",
          background:
            "radial-gradient(circle, rgba(201,168,76,0.08) 0%, transparent 70%)",
          pointerEvents: "none",
        }}
      />

      {/* Logo NIVU Music */}
      <div style={{ marginBottom: "1.75rem", zIndex: 1 }}>
        <img
          src="/nivu-logo.svg"
          alt="NIVU Music"
          style={{
            width: 72,
            height: 72,
            borderRadius: "50%",
            border: "1.5px solid rgba(201,168,76,0.35)",
            boxShadow: "0 0 24px rgba(201,168,76,0.15)",
            objectFit: "cover",
          }}
        />
      </div>

      {/* Título */}
      <h2
        style={{
          fontFamily: "'Cinzel', 'Cormorant Garamond', Georgia, serif",
          fontSize: "clamp(1.1rem, 4vw, 1.4rem)",
          fontWeight: 600,
          letterSpacing: "0.18em",
          color: "#C9A84C",
          margin: 0,
          marginBottom: "0.6rem",
          textAlign: "center",
          zIndex: 1,
        }}
      >
        PRÓXIMAMENTE
      </h2>

      {/* Línea decorativa */}
      <div
        style={{
          width: 48,
          height: 1,
          background:
            "linear-gradient(90deg, transparent, #C9A84C, transparent)",
          marginBottom: "1.25rem",
          zIndex: 1,
        }}
      />

      {/* Mensaje */}
      <p
        style={{
          fontFamily: "'Inter', system-ui, sans-serif",
          fontSize: "clamp(0.82rem, 3vw, 0.95rem)",
          color: "rgba(255,255,255,0.45)",
          textAlign: "center",
          maxWidth: 280,
          lineHeight: 1.65,
          margin: 0,
          marginBottom: "2rem",
          zIndex: 1,
        }}
      >
        Tu biblioteca está en desarrollo. Pronto podrás acceder a tus listas,
        álbumes y artistas favoritos desde aquí.
      </p>

      {/* Badge "En desarrollo" */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.5rem",
          padding: "0.45rem 1rem",
          borderRadius: 999,
          border: "1px solid rgba(201,168,76,0.25)",
          background: "rgba(201,168,76,0.06)",
          zIndex: 1,
        }}
      >
        {/* Punto pulsante */}
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            background: "#C9A84C",
            display: "inline-block",
            animation: "armory-pulse 2s ease-in-out infinite",
          }}
        />
        <span
          style={{
            fontFamily: "'Inter', system-ui, sans-serif",
            fontSize: "0.78rem",
            color: "rgba(201,168,76,0.8)",
            letterSpacing: "0.06em",
          }}
        >
          Estamos trabajando en ello
        </span>
      </div>

      {/* Keyframes inline */}
      <style>{`
        @keyframes armory-pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(0.75); }
        }
      `}</style>
    </div>
  );
}
