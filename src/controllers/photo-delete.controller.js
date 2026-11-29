import { deleteDefectPhoto } from "../services/photo-delete.service.js";

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });

export async function removePhoto(req, res) {
  const dataId = String(req.params.dataId ?? "").trim();
  const type = req.params.type;
  if (!dataId) return fail(res, 400, "ID data defect tidak valid.");
  if (!["progress", "perbaikan"].includes(type))
    return fail(res, 400, "Jenis foto tidak valid.");
  try {
    const result = await deleteDefectPhoto(dataId, type, req.user);
    if (!result)
      return fail(
        res,
        404,
        "Foto tidak ditemukan atau Anda tidak memiliki akses.",
      );
    return res
      .status(200)
      .json({ success: true, message: "Foto berhasil dihapus.", data: result });
  } catch (error) {
    console.error("Gagal menghapus foto defect:", error);
    return fail(res, 500, "Terjadi kesalahan saat menghapus foto.");
  }
}
