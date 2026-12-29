# 020 · PullInLab 续做记录

[源码与验证记录](https://github.com/7w0nder5/020-pullinlab) · [离线复测步骤](docs/verification.md)

先用[串口预算实验](docs/uniform.html)把 6 Mbaud 降至 3 Mbaud，检查最短窗口会不会溢出。连续输入需要外部 51.2 MHz 参考，详见[时钟和数据接口](fpga/uniform/README.md)。

使用板载 12 MHz 输入时，打开[时钟余量实验](docs/rate.html)，将工况 23248 的附加延迟从 0 增至 3 ns。对照[高速实现](fpga/rate/README.md)中的离线结果，区分模型推进速率与外部采样时钟。

从第 01 区的外部波形开始。先检查单位、触发时刻与最长采样间隔，再看逐点误差和时间积分。带入实验室数据时需要单独说明探头带宽和校准来源。现有样表采用合成偏差，无法验证器件的动态响应。

[核验指南](docs/verification.md)区分浏览器操作、离线审计、独立求解和重新仿真。当前项目格式为 `PullInLab/41`。

## 0.46.0 使用与复测

- 默认按区加载，桌面分组、搜索、历史回退和整页模式共用一套参数。第 01 区可以保存对照、恢复参数、放大图表。窄屏点 **调参**，打开后能直接读取两个事件的时间。
- [外部波形](docs/measurement.md)支持列映射与单位换算。内置样表为仿真值加 5 nm，不能作为器件实测。外部数据仅留在当前页面内存，项目与链接不保存波形。
- [报告](docs/report.md)覆盖全部实验区。外部波形弹窗内可单独导出两条曲线的对照图。关闭浏览器前分别下载项目和记录本。
- 运行 [核验指南](docs/verification.md)中的浏览器检查时显式指定 Microsoft Edge。保存项目片段后再切入其他工况，重新打开波形对照会按恢复的参数计算。

## 下次开机

1. 用 Microsoft Edge 打开 [docs/index.html](docs/index.html)。如有自己保存的 `PullInLab-settings.json`，点 **载入参数** 恢复这组实验输入。
2. 载入 [examples/miss-and-false-alarm.json](examples/miss-and-false-alarm.json)，点 **电容读出**。同一个 N=8 下，阶跃在 7.177 µs 触限，最长只有 5 个连续高样本，因而漏报。斜坡在 49.375 µs 报警，120 µs 观察期内没有触限。页面应同时显示两种判定。
3. 在工程目录执行下列命令核对基线。源码使用 Node.js 22 或更新版本，默认测试不需要安装额外依赖。

```sh
node tools/run-tests.mjs
node tools/build.mjs --check
node tools/run.mjs examples/step.json
node tools/run.mjs examples/miss-and-false-alarm.json
node tools/run.mjs examples/readout.json --clocks
node tools/phases.mjs --check
node tools/paired.mjs --check
node tools/design.mjs --check
node tools/noise.mjs --check
node tools/cutoff.mjs --check --refine
node tools/discharge.mjs --check --refine
node tools/population.mjs --id 171
node tools/comparison.mjs --id 23248 --phase 14 --samples
node tools/sensitivity.mjs --phase 14 --clock 21
node tools/beam.mjs --model stress --lengthUm 240
node tools/beam.mjs --combination 1953000 --diagnostic
node tools/flex.mjs --midpointPct 54
node tools/refit.mjs --check
node tools/refit.mjs --plan --noise observed --minimum 5
node tools/proof-files.mjs
node tools/witness.mjs --trace delay1 --edge 4
node tools/lessons.mjs --list
node tools/lessons.mjs --check
node tools/lessons.mjs --id 04C
node tools/supply.mjs --case residual --sweep
node validation/supply.mjs --refine
node validation/witness-edits.mjs --offline
node tools/check.mjs --package
```

## 学习路线

**模型说明 → 学习路线** 将 46 区按 8 个问题串联。点区名保留参数，点题号加载练习。[实验记录本](docs/notebook.md)保留核对记录。用 `node tools/notebook.mjs PullInLab-notebook.json --routes` 复算各路线进度。

## 当前基线

- 652 项 Node.js 自动化测试。默认终值 4.967 V，阶跃触限时间 8.461 µs，4 周期斜坡峰值为初始间隙的 28.25%。
- [扫描表](validation/study.json) 有 186 组工况，372 条轨迹。N=3 时误报 27 次、漏报 0 次。N=4 时误报 22 次、漏报 14 次。
- [独立积分](validation/independent.py) 和 [硬件检查](validation/hardware.py) 是单独运行的验证。工具、边界和结果见 [模型笔记](docs/model.md#验证范围)。
- 核心在 `src/lab.mjs`，界面源文件在 `web/`，离线页面由 `node tools/build.mjs` 生成。改动扫描模型后先复算 `node tools/study.mjs` 并核对差异，再更新保存的基线。不要直接编辑生成的 HTML。

## 第 04、05 区已实现

- [读出核心](src/readout.mjs)用 32 个采样偏移覆盖每周期 512 个积分节点。切换前端时可通过 `prepareReadout` 复用同一轨迹。原八字段与零相位扫描保持不变。
- 载入 [readout.json](examples/readout.json) 后，第 04 区显示寄生电容 25%、一阶截止频率 100 kHz 和 N = 4。偏移 9/32、10/32 的第 11 个读数分别为 1535、1538。偏移 18/32 的第 14 个时钟落在触限后。
- 372 条轨迹共 11,904 组理想读出。N = 4 时有 38 条判定翻转，可通过第 05 区逐条回放。使用 `node tools/phases.mjs --check` 核验，不要手工编辑 [phases.json](validation/phases.json)。
- [读出独立对照](validation/readout.py)核对 640 个序列的 57,830 个码。新版 RTL 复算在原硬件验证之后运行 `python -B validation/rtl.py --readout --netlist out/trip_netlist.v`。原始回归每个实现 920,273 拍，读出回归另有 77,771 拍。见 [模型说明](docs/model.md)。

## 第 06 区及复现工具

- [第 06 区](docs/index.html#paired)对照理想、仅寄生、仅限带、两种效应同时存在四个读出链路。N = 4 时，两种效应同时存在消除 608 次误报，新增 3,434 次漏报。1,504 组共同命中平均延迟 3.041 µs。每次变化可跳到第 04 区复查。
- [独立复算](validation/paired.py)在 SI 坐标重新积分运动方程和低通方程。[审计工具](validation/audit.mjs)按轨迹比较 5,784,696 个读数与 761,856 个判定的摘要，复核全部 16 档统计、分发清单和文档链接。
- 实验目录支持五种主题筛选及中英关键词搜索，Ctrl + K 打开，Alt + 1 至 9 和 0 进入前十区。Shift + PageUp / PageDown 前后翻阅 46 区。可保留 8 组读出，保存项目和复现链接。Edge 断网验证覆盖两种语言、13 种宽度、键盘、导入、回放及导出。
- `PullInLab/14` 新增布尔字段 `single`。旧文件沿用长页。单区导航测试按 1440 像素中文和 320 像素英文两套窗口遍历全部实验，检查五个主题的覆盖、留样和链接恢复。
- `PullInLab/15` 新增 `lesson`，值为 null 或[练习目录](docs/exercises.md)中的精确编号。230 套设置分别用 Node.js 和 Edge 复算。浏览器端逐题核对设置与命令行读数，并检查修改后复算、原项目还原和重载。项目撤销历史只在当前页面保留。预估和核对结果可以另存为记录本。
- 使用 Node.js 22 或更新版本和 Python 3 运行 `node tools/check.mjs --package`。该命令在临时目录打包，解压后重跑测试、重建页面与压缩包并逐字节核对。新文件同步列入 [分发清单](tools/distribution.txt)。

## 第 07 区及可编程报警器

- [选型图](docs/index.html#design)按提前量和误报上限选取阈值与连续点数。372 条选型轨迹和 310 条检验轨迹的阻尼分开。双因素前端要求提前 0.625 µs、误报上限 5% 时，自动选出 1504 码、N = 1。检验组 3,868 次按时，644 次迟报，0 次漏报和 256 次误报。
- [设计说明](docs/design.md)记录了每周期从 512 步加密至 1024 步的原因。首次扫描中 6.875 µs 的 3194 码在加密后为 3195，独立积分与 2048 步解一致，所有选型计数保持不变。
- 复算 [可编程报警器](docs/threshold.md) 使用 `python -B validation/threshold.py`。需要 Yosys 和 Icarus Verilog。验证范围为数字逻辑、通用综合网表与 iCE40 资源映射。

## 第 08 区及留出规则回放

- [噪声实验](docs/noise.md)使用 4 条规则、5 档幅度、3 种时间相关性。独立偏移与整帧固定偏移在不同规则上会给出不同方向的变化。使用 `python -B validation/noise.py` 独立核对概率递推，使用 `node tools/noise.mjs --check` 重算页面数据。
- [规则硬件回放](validation/rules.json)用双因素前端检验组的 1,206,549 个采样码，分别验证 1504 / N 1 与 1696 / N 1。可编程 RTL 与通用网表各 2,432,939 拍无失配。运行 `python -B validation/threshold.py` 后再运行 `python -B validation/rules.py --netlist out/threshold-validation/threshold_netlist.v`。

## 第 09 区与实际切断时间

- [断电实验](docs/cutoff.md)使用 4 条规则和 10 档延迟，比较 396,800 次分类。1504 码、N = 1、延迟 0.625 µs 时，检验组有 3,228 次避免触限、640 次断电后仍触限、644 次来不及切断驱动。命令行与网页导出同一惯性案例的 CSV。
- Alt + 9 可直接进入断电实验。`PullInLab/4` 单独保存断电规则及延迟，载入旧版项目时使用默认断电设置。

- [可综合延迟控制器](docs/cutoff-hardware.md)接收物理时钟延迟。零延迟直接选择报警锁存位，其他延迟逐拍计数。运行 `python -B validation/cutoff_hw.py` 复核归纳证明和两种实现。

## 第 10 区与批量复算

- [有限放电](docs/discharge.md)使用 4,124 次实际切换与 24 档负载。两档步长下 98,976 个触限标记逐个一致。按 Alt + 0 进入。项目格式 `PullInLab/5` 加入驱动端并联电容比例和 R C₀ 时间尺度，兼容前四版。
- [编号网格](src/population.mjs)对 32 档电压、256 档阻尼和 32 种上升时间编码，按位保留所有相位结果。第 10 区示例为编号 171、相位 16。用 `node tools/population.mjs --id 171` 无需批量存档即可复算。

### 复现阶跃部分

前 32 块涵盖 8,192 条阶跃轨迹。两档 JS 与独立 C++ 的 696,320 个记录字段一致。[对照摘要](validation/population-step.json)保留各块及合并后的 SHA-256。标准审计重建首块的 256 条，以下命令复算全部阶跃。去掉四处 `--count 32` 可覆盖全部上升时间。每个输出目录只存一种分辨率和一套求解器源码。

```sh
node tools/population.mjs --out out/population-1024 --count 32
node tools/population.mjs --resolution 2048 --out out/population-2048 --count 32
python -B validation/population.py generate --out out/population-reference --count 32
python -B validation/population.py compare --normal out/population-1024 --refined out/population-2048 --reference out/population-reference --count 32
```

## 第 11 区与逐编号回放

第 11 区输入编号可在本机复算一条轨迹。详见[双规则对照](docs/comparison.md)。`PullInLab/6` 新增 `policies`，单独保存编号、相位、两条规则、延迟、放电负载。第 06 区的 `comparison` 字段保持原义。第 11 区仅在点击回放时才更新主实验。

第 12 区的[单拍实验](docs/sensitivity.md)复用第 11 区的设置。`PullInLab/7` 新增 `sensitivity`，保存规则所在侧和拍号。导入时对照实际样本数检查拍号。Edge 离线测试覆盖两个方向的触限翻转、无翻转、箭头选拍、参数恢复和 CSV 字节比对。

## 第 13 区全网格与 FPGA

第 13 区的[全网格](docs/atlas.md)包含 262,144 条轨迹、536,870,912 个触限标记。主求解器每周期 1,024 步和独立 C++ 每周期 2,048 步的 1,024 块逐字节一致。运行 `node tools/atlas.mjs` 看默认格，`node validation/audit.mjs` 验证全量解压、分块摘要、64 种条件和 96 组对照。另用 Python 和 NumPy 2 运行 `python -B validation/atlas.py` 可独立复算。项目格式 `PullInLab/8` 保存全网格的独立筛选、分组轴与选中组。

离线包包括 [FPGA 源码、ROM 和协议](fpga/README.md)及[实现记录](fpga/implementation.json)。用 `node fpga/generate.mjs --check fpga` 重算期望字节。RTL 与综合后通用网表各回放 81,928 字节，无失配。iCE40UP5K-SG48 三个布局种子均满足 12 MHz。实板和串口均未接入。保留在 `out/fpga/` 的网表、位流及临时日志不随包分发，单独运行 `fpga/test_bench.py` 前须先执行完整的 `bench.py all` 生成这些产物。

## 跨区实验记录本

[实验记录本](docs/notebook.md)逐题保留最近一次核对项目、预估和实际读数。`node tools/notebook.mjs PullInLab-notebook.json` 复算整批记录。`node tools/scope.mjs` 按发行清单统计非空源码行，含注释，分开统计 Markdown，不计打包页、图片、二进制和结果文件。

## 第 46 区与交叉乘积

[整数比较](docs/ratio.md)在 14 位计时范围内等价缩减第 45 区的分数，编译 94 页 ROM。`node ratio/audit.mjs` 检查全部页、故障边界与第 57 页电路结果。`node tools/ratio.mjs --frame 15` 复现错址叠加四位翻转的误放行。项目 `PullInLab/41` 增加 `ratio`。

## 第 45 区与未量化时长

[时长分界](docs/duration.md)把第 44 区下取整多放行的组合分为三类。`node duration/audit.mjs` 复核 192,000 行有理数分界与整数计数。`node tools/duration.mjs --case extra --record | python -B duration/replay.py -` 独立核对具体请求。项目 `PullInLab/40` 增加 `duration`。

## 第 44 区与单脉冲控制器

[脉冲门控](docs/gate.md)比较关断余量、换算方向、查表和脉冲控制。`node gate/audit.mjs` 检查 33,248 条请求和串口回放。`python -B gate/rounding.py` 重算 8,588,361,792 组输入的直方图。项目 `PullInLab/39` 增加 `gate`。

## 第 43 区与压缩脉宽表

[压缩查表](docs/packed.md)用 16 位端口重建第 41 区八种固定配置的电压上限。`node packed/audit.mjs` 检查 65,544 个地址与板级回放，`python -B packed/decimal_check.py` 按 60 位十进制复算。项目 `PullInLab/38` 增加 `packed`。`validation/browser.py` 仍可一次运行，也可在同一页面和 Edge 版本下先运行 `base` 再运行 `labs`。

## 第 42 区与开关驱动梁

[开关梁](docs/port.md)把第 41 区的脉冲送进含阻尼、轴向伸长、并联电容和可切换电阻的模态方程。`node port/audit.mjs` 复算 116 条常规轨迹和 3 条临界轨迹，`python -B port/reference.py` 独立积分全部 131 条。项目 `PullInLab/37` 增加 `port`。实验仅判定观察窗口内的跨中触限。

## 第 41 区与单脉冲能量界

[脉冲和被动放电](docs/pulse.md)比较联合与分开估计。`node pulse/audit.mjs` 复验 14,220 个机械区间和 45,504 个电压上限。`python -B pulse/test_replay.py` 检查导出与改动。项目 `PullInLab/36` 增加 `pulse`。时间单位为 R Cg₀ 的 1/1024。

## 第 40 区与标签接线

[电压位接入地址标签](docs/fold.md)保留 31 位字宽，固定布局下 15 条异或接线使同址最小位差达到 6。`node fold/audit.mjs` 复算全表误放行计数和两种电路回放的对照。错址叠加三错仍会误放行。项目 `PullInLab/35` 增加 `fold`。

## 第 39 区与存储纠错

[电压界查表](docs/guard.md)覆盖 1,422 条材料配对上限。`node guard/audit.mjs` 复验 726,498 拍输入和 32,176 个 TX 跳变。`node tools/guard.mjs --frame 5` 展示三错误放行。项目 `PullInLab/34` 增加 `guard`。电路用于离线回放，未上板。

## 第 38 区与材料配对

[材料配对](docs/robust.md)用十组 12 项重拟合结果在同一位移界证明凸包内的能量结论。`node robust/audit.mjs` 检查 15,642 条记录的 31,284 个边界判定。项目 `PullInLab/33` 增加 `robust`。

## 第 37 区与能量界

[连续梁能量判据](docs/barrier.md)给出模型解存在期间的全梁位移界。两种端部估计各有 1,422 组有理数记录。`node barrier/audit.mjs` 检查 5,688 个毫伏边界判定，`python -B barrier/replay_test.py` 检查导出与改动。项目 `PullInLab/32` 增加 `barrier`。判据未通过时不能推断触限。

## 第 36 区与多模态阶跃

[固支梁瞬态](docs/ring.md)并排比较单项和多项的中点触限结果。以离散梯度法逐步平衡能量，解析振型与 DOP853 独立检查 160 条轨迹。`node motion/audit.mjs` 核对两种步长，`node tools/ring.mjs --case six` 重现 92.4% 的六项结果。项目 `PullInLab/31` 增加 `ring`。

## 第 35 区与分区电极

[固支梁频谱](docs/spectrum.md)在 18 组材料和梁长上计算前四阶振型，独立边值解对照 1,800 个振型、59,400 个采样值。`node spectrum/audit.mjs` 校核，`node tools/spectrum.mjs --case limit` 检查吸合前基频的四次方根关系。项目 `PullInLab/30` 增加 `spectrum`。只给出归一化频率比。

## 第 34 区与控制器长测

[九小时主组](docs/endurance.md)有效时间 32400.05082 秒，比较 6,173,605,095,424 拍。第 10 分钟后中断约 361 秒，空档已排除。主组与对照组时间重叠。主组 3,256 个抽样块用 RTL 与通用网表各核验 6,668,288 拍。用 `node tools/endurance.mjs --coverage` 查看共同偏移与抽样分布，用 `node tools/endurance.mjs --offset 2 --tick 3 --compare` 检查跨组差异。

[五小时对照记录](docs/endurance.md)累计运行 18000.05 秒，两种软件模型比较 1,146,487,277,568 拍。第 10 分钟后中断约 361 秒并续跑，空档未计入。616 个抽样块另用 RTL 和通用网表各核对 1,261,568 拍。`node validation/stress.mjs` 检查证据，`node tools/endurance.mjs --minute 300 --thread 1 --tick 2047` 复查末块。项目 `PullInLab/29` 增加 `endurance`。

第 34 区的 **最短回放** 只在共同抽样的 16 个偏移中选择，两个组使用相同前缀长度。原始覆盖每组 280 拍，增加六项跨组差异后为 565 拍，只增加 511 拍到期切断为 792 拍，两者兼有为 807 拍。整数权重逐段证明了下界。执行 `node tools/prefix.mjs --wait --differences` 查看方案，`node validation/prefix.mjs` 复查 CSV、二进制向量和电路报告。

## 第 33 区与错码定位

[单次替换诊断](docs/diagnosis.md)对第 31 区的两轮序列分别检查 384 × 8191 个替换和 384 × 13 个翻转。用 `node diagnosis/sweep.mjs` 对照独立 Python 位图结果，`node tools/diagnosis.mjs --case late` 复现第 132 条出错、第 134 条才发生矛盾。全程检查通过仍可能与原输入不同。项目 `PullInLab/28` 增加 `diagnosis`。

## 第 32 区与在线观测器

[在线观测器](docs/observer.md)把第 30 区的默认前向传播接入数字电路。先执行 `node tools/observer.mjs --case hole`，再用 `node validation/observer.mjs` 核对回放。五项 SAT、两种采样顺序的完整码对、1,170 条轨迹与偏移组合、三次布局布线均已核验。RTL 和通用网表各检查 1,582,257 个核心时钟和 1,550,000 个串口回放时钟。项目 `PullInLab/27` 增加 `observer`。仅数字仿真，未连接实板。

## 第 31 区与连续速度

[拍内速度](docs/tube.md)以 240 位二进制小数做区间计算。固定斜坡的两种顺序各 6144 拍，全部满足每拍 500 ppm 及 30 区行程假设。`node validation/tube-generate.mjs` 以 38 和 42 阶重算。`node tools/tube.mjs --case missed` 复核第 2082 拍内的超限。项目 `PullInLab/26` 增加 `tube`。结论只适用于列明的理想模型。

## 第 30 区与限速下的位置范围

[限速与区间](docs/envelope.md)综合本组、前向及全程读数。项目 `PullInLab/25` 增加 `envelope`。用 `node tools/envelope.mjs --speed 300 --index 65` 检查第一次前向冲突。`node validation/envelope.mjs` 对照独立位图计算的 1,136,808 个位置集合，并核对 348,000 个码界。最高速度取整数拍，连续限速须另行验证。

## 第 29 区与运动中的双次读出

[动态区间覆盖](docs/burst.md)将第 26 区的运动与第 28 区的电路连接起来，两种顺序分别积分。项目 `PullInLab/24` 增加 `burst`。用 `node tools/burst.mjs --case ramp --index 65` 检查区间外偏差。`node validation/burst.mjs --refine` 对照独立电压积分，三档步长与 21,114 次样本及 94,734 次判定一致。

## 第 28 区与定点解码

[双脉冲定点解码器](docs/decoder.md)按第 27 区固定的 1 拍与 29 拍方案，先求边界编号的交集，再换算成 Q0.16。项目 `PullInLab/23` 增加 `decoder`。运行 `node tools/decoder.mjs --first 711 --second 1808` 检查取整误收，`node validation/decoder.mjs` 复算 3636 条可达记录和 152466 个串口边沿。RTL 与通用网表逐拍比对，三次布局布线均通过 12 MHz 约束。尚未上板。

## 第 27 区与双次反演

[单次与双次的位移误差](docs/dual.md)比较一拍放空约束下的 256 个方案。项目 `PullInLab/22` 增加 `dual`。用 `node tools/dual.mjs --firstTicks 1 --secondTicks 29 --focus worst` 查看最坏观测。用 `node validation/dual.mjs` 对照独立整数观测枚举的 96,768 个结果，含连续位移域的 30,435,262 个等码区间。

## 第 26 区与检测反作用

[运动电容](docs/loading.md)把同侧检测电极的电荷、力、共享和放空接入机械轨迹。项目 `PullInLab/21` 增加 `loading`，沿用 25 区电路。用 `node tools/loading.mjs --case induced` 比较两条轨迹。用 `node validation/loading.mjs --refine` 复核 162 对实验中 11,579 次完整读数和 82 次未完成充电。

## 第 25 区与电荷共享

[电容反演](docs/meter.md)在有限充电时间下求每个整数码对应的全部位移区间，保留开闭端点。用 `node tools/meter.mjs --code 1109` 复现两个分离区间。项目 `PullInLab/20` 增加 `meter`。用 `node validation/meter.mjs` 对照 3,906 条曲线、3,128,706 个读数与 2,186,893 处分界。检测极板固定，能耗按一次放空结算。

## 第 24 区与记录一致性

[逐位翻转](docs/faults.md)对照了 655,360 次解析器级注入，组内检查捕获原解析器接受的 23,420 次单比特变化。整组同位变化仍可通过核对。整链输入包括原始 15,000,000 拍和七个短场景，RTL 与通用网表事件日志一致。运行 `node validation/faults.mjs` 离线复核 5,742 项事件及所有翻转，硬件重跑参数见手册。项目 `PullInLab/19` 新增 `fault`。

## 第 23 区与接收器

[接收器](docs/link.md)按固定 12 倍时钟解码，项目 `PullInLab/18` 新增 `link`。运行 `node validation/link.mjs` 解压核验 12 份 RTL 和网表事件日志、通用网表、局部证明记录及 174,265 条 RTL 输出时序。运行 `python -B link/run.py --self-test` 重放 74 种记录变异。重跑工具和顺序见[硬件说明](link/README.md)及[时序复核](validation/link_pulses.py)。原始发送流只有一次同步机会，四组恢复测试都另外附带新报头。

## 第 22 区与切断时限

[延迟与相位](docs/recovery.md)逐格检查被动泄放，分别列出切断时已有能量余量、泄放后取得余量、触限和仅观察至窗末四类。项目 `PullInLab/17` 追加 `recovery`，与第 21 区共享物理电路。运行 `node validation/recovery.mjs --refine` 对照 216 条驱动轨迹和 8 档放电电阻，检查 5,659,136 个切断结果及 113,246,208 个控制动作。运行 `python -B validation/recovery.py` 用本机 g++ 复算两档端电压参考。第 22 区支持全部 512 档延迟，第 21 区双轨迹回放支持其中 10 档。

## 第 21 区与有限电源

[驱动与泄放](docs/supply.md)同时积分极板运动、端口电荷、位移传感器和能量。项目 `PullInLab/16` 增加 `supply`，保存源端、泄放端、并联电容、规则、延迟和相位。游标和局部放大在重新载入时自动定位。参考解用端电压作状态，复算 369 组工况、61,194 个采样码和 8,310 个状态向量。运行 `python -B validation/supply.py` 复核压缩参考数据，`node validation/supply.mjs --refine` 对照三档步长。默认审计仅复算基准步长。

## 第 20 区与形式验证

[逐拍检查](docs/witness.md)覆盖全参数归纳证明、6 段见证、11 类状态转换、1,042 拍原始回放与 5,186 条含单拍替换的 RTL 序列。项目格式 `PullInLab/13` 增加 `witness`。旧项目默认选 D = 1 第 4 拍，无输入替换。离线校核读取压缩波形及 1,985,242 拍输出，不要求安装硬件工具。

## 第 18、19 区与测量分配

参见[重拟合和实验设计](docs/refit.md)。共有 126 个留出预测和 20 组参数灵敏度。在相同误差与组内标准差两种设定下，逐一复核全部 48,620 个分数。运行 `python -B validation/refit.py` 和 `python -B validation/allocation.py` 独立核对。项目格式 `PullInLab/12` 新增 `refit` 和 `allocation`，载入旧项目时使用 12 项伸长模型和九种梁长各一次的方案。

## 第 17 区与固支梁

参见[梁形与稳定性](docs/flex.md)。固定全组拟合的材料输入，检查 18 个吸合点及对应的 594 处梁形与零刚度扰动。用 `python -B validation/flex.py` 复核直接配点结果。项目格式 `PullInLab/11` 增加 `flex`，旧项目默认选含轴向伸长的 240 µm 梁、6 项、临界点。

## 第 15、16 区与文献静态测量

参见[梁实验](docs/beam.md)。五种模型各留出九组，独立 SI 复算见[参考文件](validation/beam-reference.json)。每种梁长取一次的 1,953,125 组中，5 组得出负模量。选择 #1953000 可查看非负约束下的重拟合，以及最近的单次替换 #1953001。项目格式 `PullInLab/10` 增加 `beam` 和 `repeatId`。旧项目默认选择 240 µm、弯曲与张力、#1953000。文献样件的静态测量和前面各区的动态示例分开保存。

## 第 14 区与串口时钟

在[串口实验](docs/uart.md)里可以查看 81,928 个字节的采样位置。RTL 与通用网表的 315,088 个跳变时间一致。独立 C++ 接收器与页面对照 64 组时钟、5,243,392 个源字节位置。运行 `node tools/uart.mjs --errorPpm=-43751 --first` 可复现停止位错误。`PullInLab/9` 追加 `uart` 保存频偏、接收初相和字节号，载入旧项目时恢复为匹配时钟。

## 全量步长复核

两档 JS 和两档 C++ 分别完成 1,024 块，四份按编号重排的结果完全相同。单份 89,128,960 字节，SHA-256 为 `0bbd34c263cc40d12aad2188a40ed9c35ed52c7df1700ec39eb7226effab979d`。离线包保留完整压缩结果和分块摘要。以下命令补齐阶跃验证目录并核验已有报告。

```sh
node tools/population.mjs --resolution 1024 --out out/population-1024
node tools/population.mjs --resolution 2048 --out out/population-2048
python -B validation/population.py generate --resolution 2048 --out out/population-reference
python -B validation/population.py generate --resolution 4096 --out out/population-reference-4096
python -B validation/atlas.py --source out/population-1024 --source out/population-reference --source out/population-2048 --source out/population-reference-4096
```

静态梁测量来自公开文献。参考板和引脚约束沿用 019 的离线目标，数字回放无法验证实际器件、开关时延或 UART 电气性能。
