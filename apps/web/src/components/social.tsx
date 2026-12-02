// Links to Hollow on X, GitHub and npm, shown in the landing nav and footer. NEXT_PUBLIC_GITHUB_URL overrides the repo
// link at build time; set it to an empty string to hide the GitHub button.
export const X_URL = "https://x.com/runhollow_ai";
export const NPM_URL = "https://www.npmjs.com/package/hollow-ai";
export const GITHUB_URL = process.env.NEXT_PUBLIC_GITHUB_URL ?? "https://github.com/runhollow/hollow";

const XIcon = () => <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden fill="currentColor"><path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3Zm-1.08 16.17h1.7L7.4 4.74H5.58l11.09 14.43Z" /></svg>;
const NpmIcon = () => <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="currentColor"><path d="M1.76 0A1.76 1.76 0 0 0 0 1.76v20.48C0 23.21.79 24 1.76 24h20.48A1.76 1.76 0 0 0 24 22.24V1.76A1.76 1.76 0 0 0 22.24 0H1.76Zm3.48 5.24h13.52v13.52h-3.38V8.62h-3.38v10.14H5.24V5.24Z" /></svg>;
const GitHubIcon = () => <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="currentColor"><path d="M12 1.5a10.5 10.5 0 0 0-3.32 20.46c.53.1.72-.23.72-.5v-1.8c-2.93.64-3.55-1.4-3.55-1.4-.48-1.22-1.17-1.54-1.17-1.54-.95-.66.08-.64.08-.64 1.06.07 1.61 1.08 1.61 1.08.94 1.6 2.46 1.14 3.06.87.1-.68.37-1.14.66-1.4-2.34-.27-4.8-1.17-4.8-5.2 0-1.15.41-2.09 1.08-2.83-.1-.27-.47-1.34.1-2.79 0 0 .89-.28 2.9 1.08a10 10 0 0 1 5.28 0c2-1.36 2.89-1.08 2.89-1.08.58 1.45.21 2.52.1 2.79.68.74 1.09 1.68 1.09 2.83 0 4.04-2.47 4.93-4.82 5.19.38.33.72.97.72 1.96v2.9c0 .28.19.61.73.5A10.5 10.5 0 0 0 12 1.5Z" /></svg>;

/** Icon buttons for the nav. */
export function SocialIcons({ className }: { className?: string }) {
  return (
    <span className={className}>
      <a href={X_URL} target="_blank" rel="noreferrer" aria-label="Hollow on X" title="Hollow on X"><XIcon /></a>
      {GITHUB_URL && <a href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="Hollow on GitHub" title="Hollow on GitHub"><GitHubIcon /></a>}
      <a href={NPM_URL} target="_blank" rel="noreferrer" aria-label="Hollow on npm" title="Hollow on npm"><NpmIcon /></a>
    </span>
  );
}

/** Text links for footer columns. */
export function SocialLinks() {
  return (
    <>
      <a href={X_URL} target="_blank" rel="noreferrer">@runhollow_ai on X ↗</a>
      {GITHUB_URL && <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub ↗</a>}
      <a href={NPM_URL} target="_blank" rel="noreferrer">npm ↗</a>
    </>
  );
}
