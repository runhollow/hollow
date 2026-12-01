import { redirect } from "next/navigation";

// The free trial moved into /chat, which starts it on its own. Old links land there.
export default function TryPage() {
  redirect("/chat");
}
