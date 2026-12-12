export type TripSummary = {
  id: string;
  status: "active" | "completed";
  startedAt: string;
  endedAt: string | null;
  startPlace: string | null;
  endPlace: string | null;
  startLat: number;
  startLng: number;
  endLat: number | null;
  endLng: number | null;
  distance: number;
  duration: number | null;
  averageSpeed: number | null;
  maxSpeed: number;
  reason: string | null;
};
export type HistoryResult =
  | { ok: false }
  | {
      ok: true;
      trips: TripSummary[];
      more: boolean;
      week: { count: number; distance: number; duration: number; partial: boolean };
    };
