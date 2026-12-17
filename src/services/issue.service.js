import pool from "../config/db.js";
import { randomUUID } from "node:crypto";

const FIELDS = [
  ["ruas_id", "Ruas"],
  ["kontrak_id", "Seksi/Kontrak"],
  ["lokasi_sta", "Lokasi/STA"],
  ["kriteria", "Kriteria"],
  ["kategori", "Kategori"],
  ["isu_permasalahan", "Isu/Permasalahan"],
  ["rencana_tindaklanjut", "Rencana Tindaklanjut"],
  ["dukungan_yang_diperlukan", "Dukungan yang diperlukan"],
  ["pic", "PIC"],
  ["output", "Output"],
  ["tanggal_isu", "Tanggal Isu"],
  ["target_selesai", "Target Selesai"],
  ["status", "Status"],
];
const TEXT_FIELDS = FIELDS.slice(2).map(([field]) => field);
const normalize = (value) =>
  value === undefined || value === null ? "" : String(value).trim();
const nullableDate = (value) => normalize(value) || null;
const nullableId = (value) => (normalize(value) ? Number(value) : null);
const payloadValues = (body) => [
  nullableId(body.ruas_id),
  nullableId(body.kontrak_id),
  ...TEXT_FIELDS.map((field) =>
    field === "tanggal_isu" || field === "target_selesai"
      ? nullableDate(body[field])
      : field === "status"
        ? normalize(body[field]) || "Open"
        : normalize(body[field]),
  ),
];
const columns = FIELDS.map(([field]) => field);
const joinedSelect = `i.id, i.issue_key, i.version, i.ruas_id, i.kontrak_id,
  r.nama AS ruas, k.nama AS seksi_kontrak,
  ${TEXT_FIELDS.map((field) => `i.${field}`).join(", ")},
  i.created_by_id, i.created_by_username, i.created_at,
  i.updated_by_id, i.updated_by_username, i.updated_at`;

async function fetchIssueById(db, id) {
  const result = await db.query(
    `
    SELECT ${joinedSelect}
    FROM public.table_issue i
    LEFT JOIN public.table_ruas r ON r.id = i.ruas_id
    LEFT JOIN public.table_kontrak k ON k.id = i.kontrak_id
    WHERE i.id = $1
  `,
    [id],
  );
  return result.rows[0];
}

export async function listRuases() {
  const result = await pool.query(
    `SELECT id, nama, inisial FROM public.table_ruas ORDER BY nama`,
  );
  return result.rows;
}
export async function listContracts(ruasId) {
  const result = await pool.query(
    `
    SELECT id, nama, ruas FROM public.table_kontrak
    WHERE ruas = $1 ORDER BY nama
  `,
    [ruasId],
  );
  return result.rows;
}

export async function listIssues() {
  const result = await pool.query(`
    WITH latest AS (
      SELECT DISTINCT ON (issue_key) *
      FROM public.table_issue
      ORDER BY issue_key, version DESC
    )
    SELECT ${joinedSelect}
    FROM latest i
    LEFT JOIN public.table_ruas r ON r.id = i.ruas_id
    LEFT JOIN public.table_kontrak k ON k.id = i.kontrak_id
  `);
  return result.rows.sort(
    (a, b) => new Date(b.updated_at) - new Date(a.updated_at),
  );
}

export async function createIssue(body, user) {
  const client = await pool.connect();
  const issueKey = randomUUID();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `
      INSERT INTO public.table_issue (
        issue_key, version, ${columns.join(", ")},
        created_by_id, created_by_username, updated_by_id, updated_by_username
      ) VALUES ($1, 1, ${columns.map((_, i) => `$${i + 2}`).join(", ")},
        $${columns.length + 2}, $${columns.length + 3},
        $${columns.length + 2}, $${columns.length + 3})
      RETURNING id
    `,
      [issueKey, ...payloadValues(body), user.id, user.username],
    );
    await client.query(
      `
      INSERT INTO public.table_issue_history
        (issue_key, version, changed_by_id, changed_by_username, changes)
      VALUES ($1, 1, $2, $3, '[]'::jsonb)
    `,
      [issueKey, user.id, user.username],
    );
    const row = await fetchIssueById(client, result.rows[0].id);
    await client.query("COMMIT");
    return row;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function updateIssue(issueKey, body, user) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      issueKey,
    ]);
    const latestResult = await client.query(
      `
      SELECT * FROM public.table_issue
      WHERE issue_key = $1 ORDER BY version DESC LIMIT 1 FOR UPDATE
    `,
      [issueKey],
    );
    const latest = latestResult.rows[0];
    if (!latest) {
      await client.query("ROLLBACK");
      return { notFound: true };
    }
    if (
      String(latest.created_by_id) !== String(user.id) &&
      String(user.role).toLowerCase() !== "superadmin"
    ) {
      await client.query("ROLLBACK");
      return { forbidden: true };
    }
    const values = payloadValues(body);
    const changes = [];
    FIELDS.forEach(([field, label], index) => {
      const oldValue = latest[field] == null ? "" : String(latest[field]);
      const newValue = values[index] == null ? "" : String(values[index]);
      if (oldValue !== newValue)
        changes.push({
          field,
          label,
          old_value: oldValue,
          new_value: newValue,
        });
    });
    if (!changes.length) {
      await client.query("COMMIT");
      return { unchanged: true, data: await fetchIssueById(client, latest.id) };
    }
    const version = Number(latest.version) + 1;
    const result = await client.query(
      `
      INSERT INTO public.table_issue (
        issue_key, version, ${columns.join(", ")},
        created_by_id, created_by_username, updated_by_id, updated_by_username
      ) VALUES ($1, $2, ${columns.map((_, i) => `$${i + 3}`).join(", ")},
        $${columns.length + 3}, $${columns.length + 4},
        $${columns.length + 5}, $${columns.length + 6})
      RETURNING id
    `,
      [
        issueKey,
        version,
        ...values,
        latest.created_by_id,
        latest.created_by_username,
        user.id,
        user.username,
      ],
    );
    await client.query(
      `
      INSERT INTO public.table_issue_history
        (issue_key, version, changed_by_id, changed_by_username, changes)
      VALUES ($1, $2, $3, $4, $5::jsonb)
    `,
      [issueKey, version, user.id, user.username, JSON.stringify(changes)],
    );
    const row = await fetchIssueById(client, result.rows[0].id);
    await client.query("COMMIT");
    return { data: row, changes };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getIssueHistory(issueKey) {
  const result = await pool.query(
    `
    SELECT id, issue_key, version, changed_by_id, changed_by_username, changed_at, changes
    FROM public.table_issue_history WHERE issue_key = $1 ORDER BY version DESC
  `,
    [issueKey],
  );
  return result.rows;
}
export async function deleteIssue(issueKey) {
  const result = await pool.query(
    `DELETE FROM public.table_issue WHERE issue_key = $1 RETURNING issue_key`,
    [issueKey],
  );
  return result.rowCount > 0;
}
