import brand from "../../../branding/umba-code.json"

export type Brand = typeof brand

export const product = brand.product
export const urls = brand.urls
export const platform = brand.platform
export const colors = brand.colors
export const typography = brand.typography
export const design = brand.design
export const agents = brand.agents
export const theme = brand.theme

export const productName = product.name
export const tagline = product.tagline

/** CSS custom properties shared by every UMBA web surface. */
export function cssVariables(mode: "dark" | "light" = "dark"): string {
  const palette = theme[mode]
  return [
    `--umba-bg: ${palette.background}`,
    `--umba-surface: ${palette.surface}`,
    `--umba-surface-raised: ${palette.surfaceRaised}`,
    `--umba-text: ${palette.text}`,
    `--umba-muted: ${palette.muted}`,
    `--umba-accent: ${palette.accent}`,
    `--umba-accent-text: ${palette.accentText}`,
    `--umba-border: ${palette.border}`,
    `--umba-font-display: ${typography.display}`,
    `--umba-font-body: ${typography.body}`,
    `--umba-font-mono: ${typography.mono}`,
  ].join("; ")
}

export function domainOf(url: string): string | undefined {
  try {
    return new URL(url).hostname
  } catch {
    return undefined
  }
}

export default brand
