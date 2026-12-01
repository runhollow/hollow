import { redirect } from "next/navigation";

// An older landing page that showed recorded sample data. The live landing at / replaces it; old links land there.
export default function Old() {
  redirect("/");
}
