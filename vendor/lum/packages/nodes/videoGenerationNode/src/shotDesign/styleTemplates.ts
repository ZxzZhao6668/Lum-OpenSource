import { styles } from "./catalog";

const photos = import.meta.glob<string>("./photos/style/*.webp", { eager: true, query: "?url", import: "default" });

export const styleTemplates = styles.map(style => ({
  id: style.id,
  name: style.label,
  prompt: style.prompt,
  image: photos[`./photos/style/${style.id}.webp`],
}));
