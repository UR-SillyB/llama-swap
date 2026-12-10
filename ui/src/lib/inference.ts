/** Shared confirmation copy so every "暂停推理" entry point means the same thing. */
export const pauseInferenceConfirm = {
  title: "暂停推理并卸载全部模型？",
  description: "暂停期间所有推理请求都会被拒绝，本地模型也会停止运行。",
  confirmLabel: "暂停推理",
} as const;

export const resumeInferenceConfirm = {
  title: "恢复接收推理请求？",
  description: "恢复后，服务器会重新接收推理请求，模型按需加载。",
  confirmLabel: "恢复推理",
} as const;

export function unloadAllConfirm(readyCount: number) {
  return {
    title: `卸载全部 ${readyCount} 个已就绪的模型？`,
    description: "这些模型将停止运行并释放占用的资源；后续请求会按需重新加载。",
    confirmLabel: "卸载全部模型",
  } as const;
}