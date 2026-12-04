/**
 * 上传校验管道测试（魔数一致性 = 防改扩展名伪图片）。
 *
 * 用户故事（#90 US-6）：超限 / 白名单外 MIME / 内容与类型不符的文件一律拒绝。
 */
import { describe, expect, it } from "bun:test";

import { validateUpload } from "./pipeline";
import { getScopeDef } from "./registry";

const AVATAR = getScopeDef("avatar");

/** 构造带真实魔数的测试文件（body 按目标体积补零填充，魔数恒在头部） */
function fileWith(bytes: number[], type: string, size = bytes.length): File {
  const body = new Uint8Array(size);
  body.set(bytes, 0);
  return new File([body], "upload.bin", { type });
}

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0];
const RIFF_HEAD = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];

describe("上传校验管道", () => {
  it("真实 PNG 通过并返回规范化类型", async () => {
    const result = await validateUpload(AVATAR, fileWith(PNG_HEAD, "image/png", 64));
    expect(result).toEqual({ ok: true, contentType: "image/png" });
  });

  it("真实 JPEG / WebP 通过", async () => {
    await expect(validateUpload(AVATAR, fileWith(JPEG_HEAD, "image/jpeg", 64))).resolves.toEqual({
      ok: true,
      contentType: "image/jpeg",
    });
    await expect(validateUpload(AVATAR, fileWith(RIFF_HEAD, "image/webp", 64))).resolves.toEqual({
      ok: true,
      contentType: "image/webp",
    });
  });

  it("空文件与超限文件拒绝", async () => {
    const empty = new File([new Uint8Array(0)], "empty.png", { type: "image/png" });
    await expect(validateUpload(AVATAR, empty)).resolves.toMatchObject({ ok: false });
    const oversized = new File([new Uint8Array(AVATAR.maxBytes + 1)], "big.png", { type: "image/png" });
    await expect(validateUpload(AVATAR, oversized)).resolves.toMatchObject({
      ok: false,
      code: "VALIDATION_ERROR",
    });
  });

  it("白名单外 MIME 拒绝（GIF）", async () => {
    const gif = fileWith([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], "image/gif", 16);
    await expect(validateUpload(AVATAR, gif)).resolves.toMatchObject({ ok: false });
  });

  it("改扩展名伪图片拒绝：声明 png 内容为 JPEG", async () => {
    const fake = fileWith(JPEG_HEAD, "image/png", 64);
    await expect(validateUpload(AVATAR, fake)).resolves.toMatchObject({
      ok: false,
      code: "VALIDATION_ERROR",
    });
  });

  it("自定义 scope：document 仅接受真实 PDF", async () => {
    const docScope = getScopeDef("document");
    const pdfHead = [0x25, 0x50, 0x44, 0x46, 0x2d];
    await expect(validateUpload(docScope, fileWith(pdfHead, "application/pdf", 32))).resolves.toEqual({
      ok: true,
      contentType: "application/pdf",
    });
    const fakePdf = fileWith(PNG_HEAD, "application/pdf", 32);
    await expect(validateUpload(docScope, fakePdf)).resolves.toMatchObject({ ok: false });
  });
});
