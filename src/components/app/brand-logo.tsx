import { cn } from "@/lib/utils";

/**
 * Logotipo SCA by IN-HSE Solutions (kit de marca en public/brand).
 * - tone "auto": a color en modo claro y en blanco en modo oscuro.
 * - tone "white": siempre en blanco (fondos Navy Noche).
 * Tamaños mínimos del manual: horizontal 120 px, vertical 80 px de ancho.
 */
const SIZES = {
  horizontal: { file: "isologo-horizontal", ratio: 182.5 / 521.5 },
  vertical: { file: "isologo-vertical", ratio: 379 / 320 },
} as const;

export function BrandLogo({
  variant = "horizontal",
  tone = "auto",
  width,
  className,
}: {
  variant?: keyof typeof SIZES;
  tone?: "auto" | "white";
  width: number;
  className?: string;
}) {
  const { file, ratio } = SIZES[variant];
  const height = Math.round(width * ratio);
  const alt = "SCA by IN-HSE Solutions";
  const style = { width, height };
  /* eslint-disable @next/next/no-img-element -- SVG estático de marca, sin optimización de imagen */
  if (tone === "white") {
    return <img src={`/brand/${file}-blanco.svg`} alt={alt} width={width} height={height} style={style} className={className} />;
  }
  return (
    <>
      <img src={`/brand/${file}-color.svg`} alt={alt} width={width} height={height} style={style} className={cn("block dark:hidden", className)} />
      <img src={`/brand/${file}-blanco.svg`} alt={alt} width={width} height={height} style={style} className={cn("hidden dark:block", className)} />
    </>
  );
  /* eslint-enable @next/next/no-img-element */
}
