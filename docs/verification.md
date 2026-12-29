# 如何核对 PullInLab 的结果

[English](verification.en.md) · [打开实验台](index.html) · [回到说明](../README.md)

先选想核对的结论。网页使用离线数据和浏览器计算。查看存档、重算数值、重新仿真电路需要的工具不同。

## 0.46.0 复测

打开第 01 区，切到第 02 区后使用浏览器后退。返回第 01 区后可[导入波形并检查残差](measurement.md)，再[保存 PNG 或独立 HTML 报告](report.md)。内置样表在仿真位移上加了 5 nm，用于验证换算和比对。仍需采集同步的动态位移、读出和关断信号，并在实板上核对。

在离线 Microsoft Edge 159.0.4402.78 中，每个窗口轮换顺序测五轮，每次打开新上下文。下表给出[30 次记录](../validation/experience.json)的分组中位数。窗口与页高用 CSS 像素表示，窄屏在桌面模拟。首次内容绘制取 FCP，加载结束取 `loadEventEnd`，切换语言从触发点击计到第二次动画帧回调。三项计时均不能说明用户完成实验需要多久。

| 窗口 | 项目 | 页高 | 首次内容绘制 ms | 加载结束 ms | 切换语言 ms |
|---|---|---:|---:|---:|---:|
| 1366 × 768 | 018 | 1,246 | 560 | 525.1 | 49.6 |
| 1366 × 768 | 019 | 999 | 140 | 114.9 | 47.9 |
| 1366 × 768 | **020** | **908** | **116** | **423.6** | **52.7** |
| 390 × 844 | 018 | 1,941 | 516 | 493.8 | 38.6 |
| 390 × 844 | 019 | 987 | 92 | 75.4 | 34.7 |
| 390 × 844 | **020** | **974** | **88** | **390.9** | **43.0** |

020 默认单区，两个窗口的页高和首次内容绘制时间均为三者最低。加载结束比 018 早，比 019 晚。切换语言仍最慢。桌面初始页面保留 4,314 个元素，018 和 019 分别为 314 和 433 个。

在仓库根目录安装好 Python Playwright 后，将 `$edge` 设为本机 Microsoft Edge 的 `msedge.exe` 完整路径。最后一条命令需要另外两个项目的本地首页。

```powershell
python -B -X utf8 validation/shell_browser.py $edge docs/index.html
python -B -X utf8 validation/measurement_browser.py $edge docs/index.html
python -B -X utf8 validation/report_browser.py $edge docs/index.html
python -B -X utf8 validation/experience.py $edge ../018-echoloom/docs/index.html ../019-lanescope/docs/index.html docs/index.html --trials 5
```

## 0.45.0 审查记录

**实测范围。** 018 EchoLoom 用 324 道钢件实测波形重建图像，019 LaneScope 用 17 条测量路径检查插损拟合。020 用[九种梁长的 45 个静态电压读数](beam.md)检验模型。还缺少动态位移、读出和关断的同步测量。[FPGA 回放](../fpga/README.md)没有将 `cut_active` 引出到外部引脚。

**验证深度。** [第 31 区](tube.md)在指定驱动下约束采样点之间的运动。[第 46 区](ratio.md)分别检查固定地址和错址情形。固定地址的检错保证不能移用到错址情形，第 15 帧有错址叠加四位翻转后误放行的反例。下文分列软件对照与电路抽样拍数。

**操作与等待。** 在离线 Microsoft Edge 159.0.4402.78 中轮换打开三个本地首页，每次新建浏览器上下文，每个尺寸各测三次。以下是默认页高和导航计时 `loadEventEnd` 中位数。后者表示加载事件结束时间，无法说明控件何时可操作。窗口尺寸为 CSS 像素，窄屏测试在桌面完成。

| 项目 | 1366 × 768 页高 | 加载结束 | 390 × 844 页高 | 加载结束 |
|---|---:|---:|---:|---:|
| 018 | 1,246 px | 522 ms | 1,941 px | 487 ms |
| 019 | 999 px | 123 ms | 987 px | 76 ms |
| 020 | 36,327 px | 1,875 ms | 66,677 px | 1,850 ms |

0.45.0 默认展开所有实验。手动切到单区后，第 01 区桌面页高为 970 px。切区没有更新地址和浏览历史，当时也缺少 PNG 导出和外部波形导入。

**干净检出。** 16 份 Windows 验证记录按原字节保留，规则见 [.gitattributes](../.gitattributes)。将 `validation/readout.json` 的 CRLF 转成 LF 会使阈值电路证据校验失败。可在全新检出目录执行 `node tools/check.mjs --package` 核查归档与重建。

## 只用浏览器

用 Microsoft Edge 打开 `docs/index.html` 或解压后的 `PullInLab.html`。无需本地服务。按 **Ctrl + K** 搜索实验，点 **模型说明 → 学习路线** 查看顺序。

| 要核对的结论 | 自己动手 | 证据适用范围 |
|---|---|---|
| 同一驱动下，改变采样相位会改变判定 | 按 **Ctrl + K**，点练习，打开 04C。把偏移依次改为 17、10、9，每次都核对 | [记录本示例](notebook.md)中最后一项是事件缺失。不能把空值当作 0 ns |
| 近似重合的电压不能唯一确定材料参数 | [15 区](index.html#beam)选择弯曲与张力，整组留出 240 µm | 九种梁长各五个文献静态读数。训练不含留出梁长。预测 11.156 V，实测均值 11.370 V。[数据出处和拟合](beam.md) |
| 默认运动符合给定速度界 | 在 [31 区](index.html#tubeLab)比较两个采样顺序，回到 30 区查看位置区间 | [逐拍外包](tube.md)覆盖两种给定驱动各 6,144 拍的连续时间，未包含测量偏差 |
| 设置延迟不等于等到断电 | [34 区](index.html#enduranceLab)展开最短回放，只切换实际断电条件 | 两组每组最短长度从 280 增至 792 拍。结论限定在[共同采样的 16 个块](endurance.md) |
| 放电开始后仍能首次触限 | [42 区](index.html#portLab)比较开关时刻与首次触限时刻 | [119 条同阶对照](port.md)中有 38 条触限，其中 18 条发生在放电阶段。触限判定使用跨中位移 |
| 同页错址保证不能直接用于错页 | 在 [46 区](index.html#ratioLab)比较第 15 帧和错页示例 | [整数比较](ratio.md)区分固定地址、同页错址和更换 ROM 内容。放行判据属于模型，不能替代实板保护验证 |

## 从源码检查

在包含 `package.json` 的目录运行。基础检查需要 Node.js 22 或更新版本。打包还需要 Python 3。日常复核使用已有存档，不会改写长测日志。无需下载数据或安装 npm 依赖。

~~~sh
node tools/build.mjs --check
node tools/run-tests.mjs
node validation/prefix.mjs
node tools/check.mjs --package
~~~

第一条检查生成的单文件页面是否与当前源码相符。第二条按发行清单运行测试，只扫描 `tests/`，同时检查清单有无遗漏。第三条核对四种最短方案、对应 CSV 和二进制向量。最后一条包含构建核对、数值与电路存档审计、测试、临时打包、解压测试、网页重建以及压缩包逐字节重建。

[发行清单](../tools/distribution.txt)列出输入文件。压缩包还含顶层页面、启动说明和 `SHA256SUMS`。清单自身不列入校验。校验可发现不一致，文件来源仍须另行确认。[验证脚本](../tools/verify_package.py)先对照本地可信源码，再从临时目录运行包内代码。只对自己信任的源码运行脚本。

## 哪些工作需要另行运行？

- **独立数值解。** [参考程序](../validation/independent.py)在 SI 单位下对照 20 条初始轨迹。[开关梁参考程序](../port/reference.py)另用端电压方程积分。[第 31 区](tube.md)的完整区间重算使用 `node validation/tube-generate.mjs`，日常检查只重新求前 32 拍并对照存档。查看各实验手册中的步长、模态数和依赖。
- **长测。** `node validation/stress.mjs` 检查两个归档、840 条分钟记录、检查点和 3,872 个抽样块。软件模型覆盖 7,320,092,372,992 拍。电路抽样每种实现覆盖 7,929,856 拍。主组和对照组时间重叠，均从第十分钟检查点恢复，约 361 秒空档不计入有效时间。
- **新电路仿真。** 系统路径上有 Icarus Verilog、vvp 和 Yosys 时，用 `python -B stress/prefix.py` 对四种短序列重新综合并仿真。也可用 `--iv-root` 指定 Windows 工具目录，`--yosys` 指定可执行文件。较长的完整抽样还需要 [C++ 引擎](../endurance/README.md)。[FPGA 说明](../fpga/README.md)单列布局布线依赖。这里没有上板测试。
- **浏览器。** [Edge 验证](../validation/browser.py)需要安装 Python Playwright 并显式传入本机 Microsoft Edge 可执行文件。脚本在断网上下文检查两种语言、13 种窗口宽度、230 道练习、项目与导出。可把 `docs/index.html base` 和 `docs/index.html labs` 依次作为可执行文件路径之后的参数。两阶段绑定同一页面、测试脚本与浏览器版本。日常审计核对[已有记录](../validation/browser.json)与页面摘要，不会启动浏览器。
