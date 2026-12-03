/**
 * LIVE-8 (2026-12-03): React chrome top (header + strip) for live pages that branch on student state
 * (anonymous / standard / Premium doormen). Same tree as the labs and the 18 live H-R pages:
 * <PublicHeader/> · <PublicStrip/> — no chrome HTML strings, no DSIH.
 * Pair with <PublicFooter/> at the end of the page.
 */
import { HEADER_NAV } from "@/features/shell/header-nav";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import {
  type AuthenticatedStudentExperience,
  studentExperienceAvatarUrl
} from "@/lib/student-experience";

type LivePublicChromeTopProps = {
  /** Signed-in student (or staff View as Student); `null` = anonymous. */
  state: AuthenticatedStudentExperience | null;
};

export async function LivePublicChromeTop({ state }: LivePublicChromeTopProps) {
  const [univMeet, avatarUrl] = await Promise.all([
    getPublishedUnivMeet(),
    state ? studentExperienceAvatarUrl(state) : Promise.resolve(null)
  ]);
  const loginHref = HEADER_NAV.login.href;

  return (
    <>
      <PublicHeader
        loginHref={loginHref}
        avatarUrl={avatarUrl}
        unreadCount={state ? state.unreadCount : 0}
        signedIn={Boolean(state)}
        notifications={state ? state.notifications : []}
        univMeet={univMeet}
      />
      <PublicStrip
        univMeet={univMeet}
        signedIn={Boolean(state)}
        name={state ? state.name : "User"}
        loginHref={loginHref}
      />
    </>
  );
}
