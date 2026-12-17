巡堰云鉴 · 单图三维建模依赖

Depth Anything V2 Small, Lihe Yang et al., Apache License 2.0
https://github.com/DepthAnything/Depth-Anything-V2
https://huggingface.co/onnx-community/depth-anything-v2-small/blob/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx
v2s-fcf51f1b.bin 为上述量化 ONNX 文件的 gzip 压缩包，未再训练或修改权重。
解压后的 SHA-256 为 fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d。
许可证见 Depth-Anything-LICENSE.txt。本功能只使用 Small 版本。

ONNX Runtime Web 1.22.0, Microsoft Corporation, MIT License
https://www.npmjs.com/package/onnxruntime-web/v/1.22.0
https://github.com/microsoft/onnxruntime/tree/v1.22.0
ort-1.22.0.bin 为 dist/ort-wasm-simd-threaded.wasm 的 gzip 压缩包。
解压后的 SHA-256 为 71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4。
构建时把 dist/ort.wasm.min.js 和 dist/ort-wasm-simd-threaded.mjs 链接到同一个 Worker，
将动态导入改为直接引用工厂函数，替换默认 WASM 路径，使用传入的内存字节。
许可证和第三方声明见 ORT-LICENSE.txt 和 ORT-ThirdPartyNotices.txt。

页面只在本机运行推理。网络版按需从同源 depth/ 目录下载这两个压缩文件。
离线版将模型和声明内嵌在 HTML 内。运行时先解压并核对哈希，再初始化推理会话。
模型输出的是单图相对深度，不提供绝对高程、测绘精度或遮挡处的真实几何。
