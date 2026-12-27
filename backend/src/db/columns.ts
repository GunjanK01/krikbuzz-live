export const matchColumns = `id, home_team AS "homeTeam", away_team AS "awayTeam", cycle, last_seq AS "lastSeq"`;
export const ballColumns = `match_id AS "matchId", seq, cycle, innings,
  over_number AS "over", ball_number AS ball, bat_runs AS "batRuns", extras,
  extra_type AS "extraType", dismissal, commentary, created_at AS "createdAt"`;
