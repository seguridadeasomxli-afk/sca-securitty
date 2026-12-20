import { cn } from "@/lib/utils";

/**
 * Logotipo SCA by IN-HSE Solutions para pantalla (kit de marca en public/brand).
 *
 * Los isologos del kit traen el respaldo «BY IN-HSE SOLUTIONS» como trazos de ~2 % de la altura: a los
 * tamaños de una interfaz queda de 3 a 4 px y se vuelve ilegible. Aquí se arma el mismo isologo con el
 * isotipo y el logotipo «SCA» en SVG y el respaldo como texto real en Poppins Medium, mayúsculas,
 * tracking 0.28em (especificación tipográfica del kit), con un tamaño mínimo legible.
 * - tone "auto": a color en modo claro y en blanco en modo oscuro.
 * - tone "white": siempre en blanco (fondos Navy Noche).
 */
const SIZES = {
  // isotipo (alto), logotipo SCA (ancho), respaldo (px)
  // proporciones del kit: el isotipo mide ~1.4 veces la altura de «SCA» (horizontal) y ~0.6 de su ancho (vertical)
  sm: { icon: 54, word: 112, endorse: 8.5, gap: 8 },
  md: { icon: 62, word: 132, endorse: 9.5, gap: 10 },
  lg: { icon: 84, word: 140, endorse: 10.5, gap: 8 },
} as const;
const WORD_RATIO = 102.66 / 301.18;
const ICON_RATIO = 98.5 / 102;

function Mark({ name, tone, w, h }: { name: "isotipo" | "sca"; tone: "auto" | "white"; w: number; h: number }) {
  const dir = name === "sca" ? "/brand/ui/sca" : "/brand/isotipo";
  const common = { width: Math.round(w), height: Math.round(h), style: { width: w, height: h }, draggable: false };
  /* eslint-disable @next/next/no-img-element -- SVG estático de marca */
  if (tone === "white") return <img src={`${dir}-blanco.svg`} alt="" {...common} className="block" />;
  return (
    <>
      <img src={`${dir}-color.svg`} alt="" {...common} className="block dark:hidden" />
      <img src={`${dir}-blanco.svg`} alt="" {...common} className="hidden dark:block" />
    </>
  );
  /* eslint-enable @next/next/no-img-element */
}

export function BrandLogo({
  variant = "horizontal",
  tone = "auto",
  size = "sm",
  className,
}: {
  variant?: "horizontal" | "vertical";
  tone?: "auto" | "white";
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const s = SIZES[size];
  const wordH = s.word * WORD_RATIO;
  const endorsement = (
    <span
      aria-hidden="true"
      className={cn(
        "block whitespace-nowrap font-medium uppercase leading-none",
        tone === "white" ? "text-white/75" : "text-brand-grafito dark:text-white/75",
      )}
      style={{ fontSize: s.endorse, letterSpacing: "0.28em", marginRight: "-0.28em" }}
    >
      by IN-HSE Solutions
    </span>
  );
  if (variant === "vertical") {
    return (
      <div role="img" aria-label="SCA by IN-HSE Solutions" className={cn("inline-flex flex-col items-center", className)}>
        <Mark name="isotipo" tone={tone} w={s.icon * ICON_RATIO} h={s.icon} />
        <div style={{ marginTop: s.gap }}>
          <Mark name="sca" tone={tone} w={s.word} h={wordH} />
        </div>
        <div style={{ marginTop: Math.round(s.endorse * 0.9) }}>{endorsement}</div>
      </div>
    );
  }
  return (
    <div role="img" aria-label="SCA by IN-HSE Solutions" className={cn("inline-flex items-center", className)} style={{ gap: s.gap }}>
      <Mark name="isotipo" tone={tone} w={s.icon * ICON_RATIO} h={s.icon} />
      <div className="flex flex-col items-end">
        <Mark name="sca" tone={tone} w={s.word} h={wordH} />
        <div style={{ marginTop: Math.round(s.endorse * 0.55) }}>{endorsement}</div>
      </div>
    </div>
  );
}
