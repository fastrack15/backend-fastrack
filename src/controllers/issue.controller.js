import {
  createIssue as insertIssue,
  deleteIssue as removeIssue,
  getIssueHistory,
  listIssues,
  listRuases,
  listContracts,
  updateIssue as saveIssueVersion,
} from "../services/issue.service.js";

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });
const clean = (value) => (typeof value === "string" ? value.trim() : "");

function validatePayload(body) {
  const payload = {};
  const fields = [
    "lokasi_sta",
    "kriteria",
    "kategori",
    "isu_permasalahan",
    "rencana_tindaklanjut",
    "dukungan_yang_diperlukan",
    "pic",
    "output",
    "tanggal_isu",
    "target_selesai",
    "status",
  ];
  for (const field of ["ruas_id", "kontrak_id"]) {
    const value = body?.[field];
    if (value === undefined || value === null || value === "")
      payload[field] = null;
    else if (!Number.isSafeInteger(Number(value)) || Number(value) <= 0)
      return { error: `Format ${field} tidak valid.` };
    else payload[field] = Number(value);
  }
  for (const field of fields) {
    const value = body?.[field];
    if (value !== undefined && value !== null && typeof value !== "string") {
      return { error: `Format ${field} tidak valid.` };
    }
    payload[field] = clean(value);
  }
  for (const field of ["tanggal_isu", "target_selesai"]) {
    if (payload[field] && !/^\d{4}-\d{2}-\d{2}$/.test(payload[field])) {
      return { error: `Format ${field} harus YYYY-MM-DD.` };
    }
  }
  return { payload };
}

export async function listRuasRows(req, res) {
  try {
    res.json({ success: true, data: await listRuases() });
  } catch (error) {
    console.error("Gagal mengambil Ruas:", error);
    fail(res, 500, "Gagal mengambil data Ruas.");
  }
}

export async function listKontrakRows(req, res) {
  const ruasId = Number(req.query.ruas_id);
  if (!Number.isSafeInteger(ruasId) || ruasId <= 0)
    return fail(res, 400, "ruas_id tidak valid.");
  try {
    res.json({ success: true, data: await listContracts(ruasId) });
  } catch (error) {
    console.error("Gagal mengambil Kontrak:", error);
    fail(res, 500, "Gagal mengambil data Kontrak.");
  }
}

export async function listIssueRows(req, res) {
  try {
    const rows = await listIssues();
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Gagal mengambil Issue:", error);
    fail(res, 500, "Gagal mengambil daftar Issue.");
  }
}

export async function createIssueRow(req, res) {
  const { payload, error } = validatePayload(req.body);
  if (error) return fail(res, 400, error);
  try {
    const row = await insertIssue(payload, req.user);
    res.status(201).json({
      success: true,
      message: "Issue berhasil ditambahkan.",
      data: row,
    });
  } catch (err) {
    console.error("Gagal membuat Issue:", err);
    fail(res, 500, "Gagal menambahkan Issue.");
  }
}

export async function updateIssueRow(req, res) {
  const issueKey = clean(req.params.issueKey);
  if (!/^[0-9a-f-]{36}$/i.test(issueKey))
    return fail(res, 400, "Issue key tidak valid.");
  const { payload, error } = validatePayload(req.body);
  if (error) return fail(res, 400, error);
  try {
    const result = await saveIssueVersion(issueKey, payload, req.user);
    if (result.notFound) return fail(res, 404, "Issue tidak ditemukan.");
    if (result.forbidden)
      return fail(
        res,
        403,
        "Anda hanya dapat mengedit Issue yang Anda buat sendiri.",
      );
    if (result.unchanged)
      return res.json({
        success: true,
        message: "Tidak ada perubahan data.",
        data: result.data,
        unchanged: true,
      });
    res.json({
      success: true,
      message: "Issue berhasil disimpan sebagai versi baru.",
      data: result.data,
    });
  } catch (err) {
    console.error("Gagal membuat versi Issue:", err);
    fail(res, 500, "Gagal menyimpan perubahan Issue.");
  }
}

export async function listIssueHistory(req, res) {
  const issueKey = clean(req.params.issueKey);
  if (!/^[0-9a-f-]{36}$/i.test(issueKey))
    return fail(res, 400, "Issue key tidak valid.");
  try {
    const rows = await getIssueHistory(issueKey);
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Gagal mengambil riwayat Issue:", error);
    fail(res, 500, "Gagal mengambil riwayat Issue.");
  }
}

export async function deleteIssueRow(req, res) {
  const issueKey = clean(req.params.issueKey);
  if (!/^[0-9a-f-]{36}$/i.test(issueKey))
    return fail(res, 400, "Issue key tidak valid.");
  try {
    const deleted = await removeIssue(issueKey);
    if (!deleted) return fail(res, 404, "Issue tidak ditemukan.");
    res.json({
      success: true,
      message: "Issue dan seluruh riwayat versinya berhasil dihapus.",
    });
  } catch (error) {
    console.error("Gagal menghapus Issue:", error);
    fail(res, 500, "Gagal menghapus Issue.");
  }
}
