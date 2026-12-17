import {
  createEvent as insertEvent,
  createUser as insertUser,
  deleteEvent as removeEvent,
  getDeletedDefects,
  permanentlyDeleteDefect,
  permanentlyDeleteAllDeletedDefects,
  getEvents,
  getRuasOptions,
  restoreDefect,
  getUsers,
  updateUser as editUser,
  deleteUser as removeUser,
  updateEvent as editEvent,
} from "../services/admin.service.js";

function normalizeIssueContractInput(value) {
  let contracts = value;

  if (typeof contracts === "string") {
    try {
      contracts = JSON.parse(contracts);
    } catch {
      return { error: "Format hak akses kontrak tidak valid." };
    }
  }

  if (contracts === undefined || contracts === null) {
    contracts = [];
  }

  if (!Array.isArray(contracts)) {
    return { error: "Hak akses kontrak harus berupa array." };
  }

  const normalized = [];

  for (const id of contracts) {
    const contractId = Number(id);

    if (!Number.isSafeInteger(contractId) || contractId <= 0) {
      return { error: "ID kontrak tidak valid." };
    }

    normalized.push(contractId);
  }

  return {
    value: [...new Set(normalized)],
  };
}

const cleanString = (value) => (typeof value === "string" ? value.trim() : "");

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });

export async function listDeletedDefects(req, res) {
  try {
    const rows = await getDeletedDefects();
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Gagal mengambil data restore:", error);
    return fail(res, 500, "Gagal mengambil daftar data restore.");
  }
}

export async function restoreDeletedDefect(req, res) {
  const dataId = cleanString(req.params.dataId);
  if (!dataId) return fail(res, 400, "data_id tidak valid.");

  try {
    const row = await restoreDefect(dataId);
    if (!row)
      return fail(res, 404, "Data tidak ditemukan atau sudah dipulihkan.");
    return res.json({
      success: true,
      message: "Data berhasil dipulihkan.",
      data: row,
    });
  } catch (error) {
    console.error("Gagal memulihkan data:", error);
    return fail(res, 500, "Gagal memulihkan data.");
  }
}

export async function permanentlyDeleteAllDeletedDefectsController(req, res) {
  try {
    const result = await permanentlyDeleteAllDeletedDefects();

    return res.json({
      success: true,
      message:
        result.failed_count === 0
          ? "Seluruh data restore berhasil diproses."
          : "Penghapusan selesai dengan beberapa data yang gagal.",
      data: result,
    });
  } catch (error) {
    console.error("Gagal menghapus seluruh data restore:", error);
    return fail(res, 500, "Gagal memproses penghapusan seluruh data restore.");
  }
}

const ALLOWED_USER_PAGES = new Set(["defect list", "issue"]);

function normalizeRequestedPages(value) {
  let pages = value;
  if (typeof pages === "string") {
    try {
      pages = JSON.parse(pages);
    } catch {
      pages = [pages];
    }
  }
  if (pages === undefined || pages === null) pages = [];
  if (!Array.isArray(pages))
    return { error: "Format pages harus berupa array." };
  if (pages.some((page) => typeof page !== "string")) {
    return { error: "Setiap halaman harus berupa teks." };
  }
  const normalized = [
    ...new Set(pages.map((page) => page.trim().toLowerCase()).filter(Boolean)),
  ];
  const invalid = normalized.filter((page) => !ALLOWED_USER_PAGES.has(page));
  if (invalid.length) {
    return {
      error: `Halaman tidak tersedia untuk role ini: ${invalid.join(", ")}.`,
    };
  }
  return { value: normalized };
}

export async function createAdminUser(req, res) {
  const username = cleanString(req.body?.username);
  const fullname = cleanString(req.body?.fullname);
  const password =
    typeof req.body?.password === "string" ? req.body.password : "";
  const role = cleanString(req.body?.role).toLowerCase();
  const ruasInput = req.body?.ruas;

  if (!username || !fullname || !password || !role) {
    return fail(
      res,
      400,
      "Username, fullname, password, dan role wajib diisi.",
    );
  }
  if (!["user", "admin"].includes(role)) {
    return fail(res, 400, "Role hanya boleh user atau admin.");
  }
  if (password.length < 8) {
    return fail(res, 400, "Password minimal 8 karakter.");
  }

  const ruas = Array.isArray(ruasInput)
    ? ruasInput
    : typeof ruasInput === "string"
      ? [ruasInput]
      : [];

  const isGuestAccount = username.toLowerCase() === "guest" && role === "user";
  if (
    (!isGuestAccount && ruas.length === 0) ||
    ruas.some((item) => typeof item !== "string" || !item.trim())
  ) {
    return fail(
      res,
      400,
      "Pilih minimal satu ruas yang valid. Akun guest boleh tanpa ruas.",
    );
  }

  const pages = normalizeRequestedPages(req.body?.pages);

  if (pages.error) return fail(res, 400, pages.error);

  const issueContracts = normalizeIssueContractInput(req.body?.issue_contracts);

  if (issueContracts.error) return fail(res, 400, issueContracts.error);

  try {
    const user = await insertUser({
      username,
      fullname,
      password,
      role,
      ruas,
      pages: pages.value,
      issue_contracts: issueContracts.value,
    });

    return res.status(201).json({
      success: true,
      message: "User berhasil dibuat.",
      data: user,
    });
  } catch (error) {
    if (error.statusCode === 409) return fail(res, 409, error.message);
    console.error("Gagal membuat user:", error);
    return fail(res, 500, "Gagal membuat user.");
  }
}

export async function listRuasOptions(req, res) {
  try {
    const rows = await getRuasOptions();
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Gagal mengambil pilihan ruas:", error);
    return fail(res, 500, "Gagal mengambil pilihan ruas.");
  }
}

export async function listUsers(req, res) {
  try {
    const rows = await getUsers();
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Gagal mengambil data user:", error);
    return fail(res, 500, "Gagal mengambil data user.");
  }
}

export async function permanentlyDeleteDeletedDefect(req, res) {
  const dataId = cleanString(req.params.dataId);
  if (!dataId) return fail(res, 400, "data_id tidak valid.");

  try {
    const result = await permanentlyDeleteDefect(dataId);
    if (!result) {
      return fail(res, 404, "Data tidak ditemukan atau bukan data terhapus.");
    }
    return res.json({
      success: true,
      message: "Data dan foto terkait berhasil dihapus permanen.",
      data: result,
    });
  } catch (error) {
    console.error("Gagal menghapus data secara permanen:", error);
    return fail(
      res,
      500,
      "Gagal menghapus data secara permanen. Periksa relasi database dan log backend.",
    );
  }
}

const validateUserPayload = (body, { requirePassword = false } = {}) => {
  const username = cleanString(body?.username);
  const fullname = cleanString(body?.fullname);
  const password = typeof body?.password === "string" ? body.password : "";
  const role = cleanString(body?.role).toLowerCase();
  const ruasInput = body?.ruas;
  const ruas = Array.isArray(ruasInput)
    ? ruasInput
    : typeof ruasInput === "string"
      ? [ruasInput]
      : [];

  if (!username || !fullname || !role) {
    return { error: "Username, fullname, dan role wajib diisi." };
  }
  if (!["user", "admin"].includes(role)) {
    return { error: "Role hanya boleh user atau admin." };
  }
  if (requirePassword && !password) {
    return { error: "Password wajib diisi." };
  }
  if (password && password.length < 8) {
    return { error: "Password minimal 8 karakter." };
  }
  const isGuestAccount = username.toLowerCase() === "guest" && role === "user";
  if (
    (!isGuestAccount && !ruas.length) ||
    ruas.some((item) => typeof item !== "string" || !item.trim())
  ) {
    return {
      error: "Pilih minimal satu ruas yang valid. Akun guest boleh tanpa ruas.",
    };
  }
  return { username, fullname, password, role, ruas };
};

export async function updateAdminUser(req, res) {
  const userId = cleanString(req.params.userId);
  if (!/^\d+$/.test(userId)) return fail(res, 400, "ID user tidak valid.");

  const payload = validateUserPayload(req.body);
  if (payload.error) return fail(res, 400, payload.error);
  const pages = normalizeRequestedPages(req.body?.pages);
  if (pages.error) return fail(res, 400, pages.error);
  payload.pages = pages.value;
  payload.issue_contracts = req.body?.issue_contracts ?? [];

  try {
    const user = await editUser(userId, payload);
    if (!user) return fail(res, 404, "User tidak ditemukan.");
    return res.json({
      success: true,
      message: "User berhasil diperbarui.",
      data: user,
    });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    console.error("Gagal memperbarui user:", error);
    return fail(res, 500, "Gagal memperbarui user.");
  }
}

export async function deleteAdminUser(req, res) {
  const userId = cleanString(req.params.userId);
  if (!/^\d+$/.test(userId)) return fail(res, 400, "ID user tidak valid.");

  try {
    const user = await removeUser(userId, req.user?.id);
    if (!user)
      return fail(
        res,
        404,
        "User tidak ditemukan atau akun superadmin tidak dapat dihapus.",
      );
    return res.json({
      success: true,
      message: "User berhasil dihapus.",
      data: user,
    });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    console.error("Gagal menghapus user:", error);
    return fail(res, 500, "Gagal menghapus user.");
  }
}

export async function listEvents(req, res) {
  try {
    const rows = await getEvents();
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Gagal mengambil event:", error);
    return fail(res, 500, "Gagal mengambil daftar event.");
  }
}

const validateEventPayload = (body) => {
  const kegiatan = cleanString(body?.kegiatan);
  const ruas = cleanString(body?.ruas);
  const status = cleanString(body?.status).toUpperCase();

  if (!kegiatan || !ruas || !status) {
    return { error: "Kegiatan, ruas, dan status wajib diisi." };
  }
  if (!["ON", "OFF"].includes(status)) {
    return { error: "Status hanya boleh ON atau OFF." };
  }

  return { kegiatan, ruas, status };
};

export async function createAdminEvent(req, res) {
  const payload = validateEventPayload(req.body);
  if (payload.error) return fail(res, 400, payload.error);

  try {
    const event = await insertEvent(payload);
    return res.status(201).json({
      success: true,
      message: "Event berhasil dibuat.",
      data: event,
    });
  } catch (error) {
    console.error("Gagal membuat event:", error);
    return fail(res, 500, "Gagal membuat event.");
  }
}

export async function updateAdminEvent(req, res) {
  const secretId = cleanString(req.params.secretId);
  if (!secretId) return fail(res, 400, "secret_id tidak valid.");

  const payload = validateEventPayload(req.body);
  if (payload.error) return fail(res, 400, payload.error);

  try {
    const event = await editEvent(secretId, payload);
    if (!event) return fail(res, 404, "Event tidak ditemukan.");
    return res.json({
      success: true,
      message: "Event berhasil diperbarui.",
      data: event,
    });
  } catch (error) {
    console.error("Gagal memperbarui event:", error);
    return fail(res, 500, "Gagal memperbarui event.");
  }
}

export async function deleteAdminEvent(req, res) {
  const secretId = cleanString(req.params.secretId);
  if (!secretId) return fail(res, 400, "secret_id tidak valid.");

  try {
    const result = await removeEvent(secretId);
    if (!result) return fail(res, 404, "Event tidak ditemukan.");
    if (result.blocked) {
      return fail(
        res,
        409,
        "Event tidak dapat dihapus karena masih digunakan oleh data defect.",
      );
    }
    return res.json({
      success: true,
      message: "Event berhasil dihapus.",
      data: result.event,
    });
  } catch (error) {
    console.error("Gagal menghapus event:", error);
    return fail(res, 500, "Gagal menghapus event.");
  }
}
