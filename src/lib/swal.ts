import Swal from "sweetalert2";

export const Toast = Swal.mixin({
  toast: true,
  position: "top-end",
  showConfirmButton: false,
  timer: 3000,
  timerProgressBar: true,
  didOpen: (toast) => {
    toast.onmouseenter = Swal.stopTimer;
    toast.onmouseleave = Swal.resumeTimer;
  },
});

export const showSuccess = (title: string, text?: string) => {
  return Swal.fire({
    toast: true,
    position: "top-end",
    icon: "success",
    title,
    text,
    showConfirmButton: false,
    timer: 2000,
    timerProgressBar: true,
    showClass: {
      popup: "swal2-show animate-in fade-in slide-in-from-top-2 duration-300",
    },
    hideClass: {
      popup: "swal2-hide animate-out fade-out duration-500",
    },
    width: "auto",
    padding: "0.75rem 1rem",
    customClass: {
      popup: "rounded-xl shadow-lg border border-emerald-500/30 bg-background/95 backdrop-blur-sm text-foreground text-left !w-auto !max-w-[90vw] sm:!max-w-md",
      title: "!text-sm !font-semibold !text-foreground !m-0 !p-0 !ml-2.5",
      htmlContainer: "!text-xs !text-muted-foreground !mt-1 !mb-0 !p-0 !ml-2.5 leading-relaxed",
      icon: "!scale-90 !m-0 !-mx-1",
    },
    didOpen: (toast) => {
      toast.onmouseenter = Swal.stopTimer;
      toast.onmouseleave = Swal.resumeTimer;
    },
  });
};

export const showError = (title: string, text?: string) => {
  return Swal.fire({
    icon: "error",
    title,
    text: text || "Terjadi kesalahan pada sistem.",
    confirmButtonColor: "#ef4444",
    confirmButtonText: "Tutup",
    customClass: {
      popup: "rounded-2xl",
      confirmButton: "rounded-xl font-medium px-5 py-2.5",
    },
  });
};

export const showWarning = (title: string, text?: string) => {
  return Swal.fire({
    icon: "warning",
    title,
    text,
    confirmButtonColor: "#f59e0b",
    confirmButtonText: "Mengerti",
    customClass: {
      popup: "rounded-2xl",
      confirmButton: "rounded-xl font-medium px-5 py-2.5",
    },
  });
};

export const showConfirm = async (
  title: string,
  text: string,
  confirmButtonText = "Ya, lanjutkan",
  cancelButtonText = "Batal",
  confirmButtonColor = "#2563eb"
): Promise<boolean> => {
  const result = await Swal.fire({
    title,
    text,
    icon: "question",
    showCancelButton: true,
    confirmButtonColor,
    cancelButtonColor: "#64748b",
    confirmButtonText,
    cancelButtonText,
    reverseButtons: true,
    customClass: {
      popup: "rounded-2xl",
      confirmButton: "rounded-xl font-medium px-5 py-2.5",
      cancelButton: "rounded-xl font-medium px-5 py-2.5",
    },
  });

  return result.isConfirmed;
};

export const showDeleteConfirm = async (
  itemDescription: string,
  customText?: string
): Promise<boolean> => {
  const result = await Swal.fire({
    title: customText ? itemDescription : "Konfirmasi Hapus",
    text:
      customText ||
      `Apakah Anda yakin ingin menghapus "${itemDescription}"? Tindakan ini tidak dapat dibatalkan.`,
    icon: "warning",
    showCancelButton: true,
    confirmButtonColor: "#ef4444",
    cancelButtonColor: "#64748b",
    confirmButtonText: "Ya, Hapus!",
    cancelButtonText: "Batal",
    reverseButtons: true,
    customClass: {
      popup: "rounded-2xl",
      confirmButton: "rounded-xl font-medium px-5 py-2.5",
      cancelButton: "rounded-xl font-medium px-5 py-2.5",
    },
  });

  return result.isConfirmed;
};

export default Swal;

