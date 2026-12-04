"use client";

import { deleteAvatarAction, uploadAvatarAction } from "@/actions/uploads";

/**
 * 头像上传/删除处理器（#90：走 Server Actions，dataURL 兜底通道已移除）。
 *
 * @returns 官方 emailAndPassword.avatar 所需的 upload/delete 处理器
 */
export function buildAvatarHandlers() {
  return {
    upload: async (file: File) => {
      const result = await uploadAvatarAction(file);
      if (!result.ok) throw new Error(result.error.message);
      return result.data.url;
    },
    delete: async () => {
      const result = await deleteAvatarAction();
      if (!result.ok) throw new Error(result.error.message);
    },
  };
}
