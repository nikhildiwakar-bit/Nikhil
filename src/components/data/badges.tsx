import type { AttendanceStatus, MatchStatus, PlayerStatus } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { titleCase } from "@/lib/format";

const playerTone = {
  ACTIVE: "success",
  INJURED: "warning",
  INACTIVE: "neutral",
  ALUMNI: "neutral",
} as const;
const matchTone = {
  SCHEDULED: "neutral",
  LIVE: "primary",
  COMPLETED: "success",
  POSTPONED: "warning",
  CANCELLED: "danger",
} as const;
const attendanceTone = {
  PRESENT: "success",
  LATE: "warning",
  ABSENT: "danger",
  EXCUSED: "neutral",
} as const;

export const PlayerStatusBadge = ({ status }: { status: PlayerStatus }) => (
  <Badge tone={playerTone[status]}>{titleCase(status)}</Badge>
);
export const MatchStatusBadge = ({ status }: { status: MatchStatus }) => (
  <Badge tone={matchTone[status]}>{titleCase(status)}</Badge>
);
export const AttendanceBadge = ({ status }: { status: AttendanceStatus }) => (
  <Badge tone={attendanceTone[status]}>{titleCase(status)}</Badge>
);

export function ResultBadge({ us, them }: { us: number | null; them: number | null }) {
  if (us == null || them == null) return null;
  const tone = us > them ? "success" : us < them ? "danger" : "neutral";
  return (
    <Badge tone={tone}>
      {us > them ? "W" : us < them ? "L" : "D"} {us}–{them}
    </Badge>
  );
}
