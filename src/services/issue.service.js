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

export async function getUserIssueAccess(userId, role) {
  if (String(role).toLowerCase() === "superadmin") {
    const all = await pool.query(`
      SELECT k.id, k.nama, k.ruas AS ruas_id, r.nama AS ruas, r.inisial
      FROM public.table_kontrak k
      LEFT JOIN public.table_ruas r ON r.id = k.ruas
      ORDER BY r.nama, k.nama
    `);
    return { all: true, contracts: all.rows };
  }
  const result = await pool.query(
    `SELECT issue_contracts FROM public.table_user WHERE id = $1`,
    [userId],
  );
  let ids = result.rows[0]?.issue_contracts ?? [];
  if (ids === "ALL") {
    const all = await pool.query(`
      SELECT k.id, k.nama, k.ruas AS ruas_id, r.nama AS ruas, r.inisial
      FROM public.table_kontrak k
      LEFT JOIN public.table_ruas r ON r.id = k.ruas
      ORDER BY r.nama, k.nama
    `);
    return { all: true, contracts: all.rows };
  }
  if (typeof ids === "string") {
    try {
      ids = JSON.parse(ids);
    } catch {
      ids = [];
    }
  }
  if (!Array.isArray(ids)) ids = [];
  ids = [
    ...new Set(
      ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ];
  if (!ids.length) return { all: false, contracts: [] };
  const contracts = await pool.query(
    `
    SELECT k.id, k.nama, k.ruas AS ruas_id, r.nama AS ruas, r.inisial
    FROM public.table_kontrak k
    LEFT JOIN public.table_ruas r ON r.id = k.ruas
    WHERE k.id = ANY($1::bigint[])
    ORDER BY r.nama, k.nama
  `,
    [ids],
  );
  return { all: false, contracts: contracts.rows };
}

export async function listRuases(allowedContractIds = null) {
  const params = [];
  let where = "";
  if (Array.isArray(allowedContractIds)) {
    params.push(allowedContractIds);
    where = "WHERE k.id = ANY($1::bigint[])";
  }
  const result = await pool.query(
    `
    SELECT DISTINCT r.id, r.nama, r.inisial
    FROM public.table_ruas r
    ${where ? `JOIN public.table_kontrak k ON k.ruas = r.id ${where}` : ""}
    ${where ? "" : ""}
    ORDER BY r.nama
  `,
    params,
  );
  return result.rows;
}
export async function listContracts(ruasId, allowedContractIds = null) {
  const params = [ruasId];
  let accessFilter = "";
  if (Array.isArray(allowedContractIds)) {
    params.push(allowedContractIds);
    accessFilter = "AND id = ANY($2::bigint[])";
  }
  const result = await pool.query(
    `SELECT id, nama, ruas FROM public.table_kontrak
     WHERE ruas = $1 ${accessFilter} ORDER BY nama`,
    params,
  );
  return result.rows;
}

export async function listIssues(allowedContractIds = null) {
  const params = [];
  let accessFilter = "";
  if (Array.isArray(allowedContractIds)) {
    params.push(allowedContractIds);
    accessFilter = "WHERE i.kontrak_id = ANY($1::bigint[])";
  }
  const result = await pool.query(
    `
    WITH latest AS (
      SELECT DISTINCT ON (issue_key) *
      FROM public.table_issue
      ORDER BY issue_key, version DESC
    )
    SELECT ${joinedSelect}
    FROM latest i
    LEFT JOIN public.table_ruas r ON r.id = i.ruas_id
    LEFT JOIN public.table_kontrak k ON k.id = i.kontrak_id
    ${accessFilter}
  `,
    params,
  );
  return result.rows.sort(
    (a, b) => new Date(b.updated_at) - new Date(a.updated_at),
  );
}

export async function getContractRuasId(contractId) {
  const result = await pool.query(
    `SELECT ruas FROM public.table_kontrak WHERE id = $1`,
    [contractId],
  );
  return result.rows[0]?.ruas ?? null;
}

export async function getIssueContractId(issueKey) {
  const result = await pool.query(
    `SELECT kontrak_id FROM public.table_issue
     WHERE issue_key = $1 ORDER BY version DESC LIMIT 1`,
    [issueKey],
  );
  return result.rows[0]?.kontrak_id ?? null;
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
