import { approvePhoto, declinePhoto } from "../services/approval.service.js";

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });

export async function approve(req, res) {
  const approvedId = Number(req.params.id);
  if (!Number.isSafeInteger(approvedId) || approvedId <= 0)
    return fail(res, 400, "ID foto approved tidak valid.");
  try {
    const result = await approvePhoto(approvedId, req.user);
    if (!result)
      return fail(
        res,
        404,
        "Foto pending tidak ditemukan atau Anda tidak memiliki akses.",
      );
    return res
      .status(200)
      .json({
        success: true,
        message: "Foto perbaikan berhasil disetujui.",
        data: result,
      });
  } catch (error) {
    console.error("Gagal approve foto perbaikan:", error);
    return fail(res, 500, "Terjadi kesalahan saat menyetujui foto.");
  }
}

export async function decline(req, res) {
  const approvedId = Number(req.params.id);
  if (!Number.isSafeInteger(approvedId) || approvedId <= 0)
    return fail(res, 400, "ID foto approved tidak valid.");
  try {
    const result = await declinePhoto(approvedId, req.user);
    if (!result)
      return fail(
        res,
        404,
        "Foto pending tidak ditemukan atau Anda tidak memiliki akses.",
      );
    return res.status(200).json({
      success: true,
      message: result.photoDeleted
        ? "Foto ditolak dan file foto berhasil dihapus."
        : "Foto ditolak. File foto tidak ditemukan pada storage backend atau gagal dihapus.",
      data: result,
    });
  } catch (error) {
    console.error("Gagal decline foto perbaikan:", error);
    return fail(res, 500, "Terjadi kesalahan saat menolak foto.");
  }
}
