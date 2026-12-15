import { redirect } from "next/navigation";

/** "Book a free 15min clarity call" links here; the popup opens Quick Call in place. Opened on its own, it goes to Contact. */
export default function QuickCallPage() {
  redirect("/contact");
}
