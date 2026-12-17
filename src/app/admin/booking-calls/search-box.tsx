"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import "@/features/lms/lms-admin.css";

/**
 * Booking Calls → search a student by name, email or phone, the same box as "Search your courses" (LMS). The list
 * filters as you type (0.3s after the last key); the words go in ?q= so the tab and From filter are kept, and the
 * server does the search (page.tsx).
 */
export function BookingCallsSearch({ initial }: { initial: string }) {
  const id = useId();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(initial);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function onChange(next: string) {
    setValue(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const query = new URLSearchParams(params.toString());
      const words = next.trim();
      if (words) query.set("q", words);
      else query.delete("q");
      const search = query.toString();
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
    }, 300);
  }

  return (
    <div className="ops-lms-field ops-lms-courses-search" style={{ marginBottom: 16 }}>
      <label htmlFor={id}>Search student</label>
      <input
        id={id}
        className="ops-lms-input"
        type="search"
        maxLength={80}
        placeholder="Name, email or phone"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
