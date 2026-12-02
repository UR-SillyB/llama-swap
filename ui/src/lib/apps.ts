// External apps linked from the console (ui-redesign 12.10): the AI studio and
// the document parser. They are not hash routes — each is a full-page link to
// an upstream that llama-swap exposes under /upstream/<model id>/. The sidebar
// and the command palette both read this module; an entry shows only while the
// model that serves it exists.
import { derived } from "svelte/store";
import type { Readable } from "svelte/store";
import type { Component } from "svelte";
import { FileText, WandSparkles } from "@lucide/svelte";
import { apiUrl } from "./apiPath";
import { models } from "../stores/api";

export interface ExternalApp {
  id: string;
  title: string;
  /** Model whose upstream serves the app; the entry shows while it exists. */
  modelId: string;
  /** Resolved against the mount prefix (lib/apiPath.ts). */
  href: string;
  icon: Component;
  description: string;
  keywords: string[];
  /** Deep links the command palette offers as "{title} › {section}". */
  sections?: { title: string; hash: string; keywords?: string[] }[];
}

export const apps: ExternalApp[] = [
  {
    id: "image-gateway",
    title: "AI 创作台",
    modelId: "image-gateway",
    href: apiUrl("/upstream/image-gateway/"),
    icon: WandSparkles,
    description: "图像编辑、智能扩图、万物移除、局部重绘",
    keywords: ["studio", "comfyui", "创作", "绘图", "扩图", "重绘", "换装"],
    sections: [
      { title: "图像编辑", hash: "#/edit", keywords: ["edit", "改图"] },
      { title: "智能扩图", hash: "#/outpaint", keywords: ["outpaint", "扩图"] },
      { title: "万物移除", hash: "#/remove", keywords: ["remove", "移除", "擦除"] },
      { title: "局部重绘", hash: "#/inpaint", keywords: ["inpaint", "重绘", "涂抹"] },
    ],
  },
  {
    id: "mineru",
    title: "文档解析",
    modelId: "mineru",
    href: apiUrl("/upstream/mineru/"),
    icon: FileText,
    description: "PDF / 图片转 Markdown",
    keywords: ["mineru", "pdf", "ocr", "文档", "解析"],
  },
];

/** Apps whose serving model currently exists in $models. */
export const visibleApps: Readable<ExternalApp[]> = derived(models, ($models) => {
  const ids = new Set($models.map((model) => model.id));
  return apps.filter((app) => ids.has(app.modelId));
});

/**
 * The app a model's detail page should link to: the serving model itself, or
 * the engine model a studio app is built around (comfyui_auto → AI 创作台).
 * Undefined when the model has no app.
 */
export function appForModel(modelId: string): ExternalApp | undefined {
  if (modelId === "comfyui_auto") return apps.find((app) => app.id === "image-gateway");
  return apps.find((app) => app.modelId === modelId);
}
