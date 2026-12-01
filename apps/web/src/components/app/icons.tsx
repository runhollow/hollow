// Line icons for the console rail, 16px grid, stroke follows currentColor.
export type IconName =
  | "dashboard" | "playground" | "models" | "media" | "sealed" | "deposit" | "withdraw" | "stake" | "ledger" | "activity" | "proof"
  | "keys" | "webhooks" | "orgs" | "settings" | "admin" | "search" | "plus" | "fold" | "unfold" | "more" | "close" | "signout" | "signin" | "chat" | "usage" | "credit"
  | "text" | "video" | "music" | "clip" | "spark" | "copy" | "retry" | "clock" | "shield" | "chevron" | "image";

const P: Record<IconName, string> = {
  dashboard: "M2 2h5v6H2zM9 2h5v3H9zM9 7h5v7H9zM2 10h5v4H2z",
  playground: "M2 3h12v10H2zM4.5 6.5 6.5 8l-2 1.5M8 10h3",
  models: "M8 1.8 14 5v6l-6 3.2L2 11V5zM2 5l6 3.2L14 5M8 8.2v6",
  media: "M2 3h12v10H2zM2 10.5l3.5-3 3 2.5 2-1.5 3.5 3M10.5 6.2a.7.7 0 1 0 0-.01",
  sealed: "M4 7V5a4 4 0 0 1 8 0v2M3 7h10v7H3zM8 9.5v2",
  deposit: "M8 2v8M4.5 6.5 8 10l3.5-3.5M2.5 13.5h11",
  withdraw: "M8 10V2M4.5 5.5 8 2l3.5 3.5M2.5 13.5h11",
  stake: "M3 4.5C3 3.7 5.2 3 8 3s5 .7 5 1.5S10.8 6 8 6 3 5.3 3 4.5zM3 4.5v3C3 8.3 5.2 9 8 9s5-.7 5-1.5v-3M3 7.5v3c0 .8 2.2 1.5 5 1.5s5-.7 5-1.5v-3",
  ledger: "M3 2h10v12H3zM5.5 5h5M5.5 8h5M5.5 11h3",
  activity: "M1.5 8h3l2-5 3 10 2-5h3",
  proof: "M8 2.5v3M8 5.5 4 9.5M8 5.5l4 4M2.5 9.5h3v3h-3zM10.5 9.5h3v3h-3zM6.5 1h3v2.5h-3z",
  keys: "M10 2.5a3.5 3.5 0 1 1-2.9 5.5L2 13.1V14h2v-1.5h1.5V11H7l.9-.9",
  webhooks: "M5.5 10.5a3 3 0 1 1 3-4.5M10.5 5.5a3 3 0 1 1-1.4 5.6M8 13.5h4.5",
  orgs: "M5.5 7a2.2 2.2 0 1 0 0-4.4A2.2 2.2 0 0 0 5.5 7zM1.5 13.5c0-2.2 1.8-4 4-4s4 1.8 4 4M11 7.5a1.8 1.8 0 1 0 0-3.6M12 9.8c1.5.4 2.5 1.8 2.5 3.7",
  settings: "M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
  admin: "M8 1.5 13.5 4v4c0 3-2.4 5.6-5.5 6.5C4.9 13.6 2.5 11 2.5 8V4zM5.5 8 7.3 9.8 10.8 6.3",
  search: "M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM10.6 10.6 14 14",
  plus: "M8 3v10M3 8h10",
  fold: "M2 2.5h12v11H2zM6 2.5v11M10.5 6 9 8l1.5 2",
  unfold: "M2 2.5h12v11H2zM6 2.5v11M9 6l1.5 2L9 10",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  close: "M3.5 3.5l9 9M12.5 3.5l-9 9",
  signout: "M6 2.5H2.5v11H6M10 5l3 3-3 3M13 8H6",
  signin: "M10 2.5h3.5v11H10M6 5l3 3-3 3M9 8H2",
  chat: "M2 3h12v8H6l-3 2.5V11H2z",
  credit: "M1.5 3.5h13v9h-13zM1.5 6.5h13M4 10h3",
  usage: "M2 13.5h12M3.5 13.5V9M6.5 13.5V5M9.5 13.5V7.5M12.5 13.5V3",
  text: "M2.5 3h11v8h-7l-3 2.5V11h-1zM5 6h6M5 8.5h4",
  image: "M2 3h12v10H2zM2 10.5l3.5-3 3 2.5 2-1.5 3.5 3M10.5 6.2a.7.7 0 1 0 0-.01",
  video: "M2 4h8.5v8H2zM10.5 7l3.5-2v6l-3.5-2",
  music: "M6 12V3.5l7-1.5V10.5M6 12a1.8 1.8 0 1 1-3.6 0A1.8 1.8 0 0 1 6 12zM13 10.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0z",
  clip: "M8 3v10M3 8h10",
  spark: "M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M3.4 3.4l2.1 2.1M10.5 10.5l2.1 2.1M3.4 12.6l2.1-2.1M10.5 5.5l2.1-2.1",
  copy: "M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3",
  retry: "M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8",
  clock: "M4 2h8M4 14h8M5 2c0 3 6 3 6 6s-6 3-6 6M11 2c0 3-6 3-6 6s6 3 6 6",
  shield: "M8 1.5 13.5 4v4c0 3-2.4 5.6-5.5 6.5C4.9 13.6 2.5 11 2.5 8V4z",
  chevron: "M4.5 6.5 8 10l3.5-3.5",
};

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={name === "more" ? 2.6 : 1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flex: "none" }}>
      <path d={P[name]} />
    </svg>
  );
}
