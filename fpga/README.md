# PullInLab · iCEBreaker 离线数字回放

本目录只实现离线 FPGA 数字回放。流程不会发现、连接或驱动实板、串口、USB、
编程器或外部开关，也不提供设备采集、烧录或上传命令。

## 固定目标

- 参考板为 `iCEBreaker v1.0e`
- 器件为 `iCE40UP5K-SG48`
- 数字时钟约束为 12 MHz
- `CLK` 使用引脚 35
- `TX` 使用引脚 9
- 顶层为 `board(CLK,TX)`

约束来自 [icebreaker.pcf](icebreaker.pcf)。该 PCF 只约束时钟和 FTDI UART TX，
没有把 `cut_active` 接到外部引脚。

## 工况与 ROM

`generate.mjs` 直接读取 `src/population.mjs` 的 `populationCase(id)`、
`src/cutoff.mjs` 的 `prepareCutoff` 和 `CUT_DELAYS`、`src/noise.mjs` 的
`NOISE_RULES`。工况顺序固定为 9、171、173、23248。

每条工况都有一个 1024×16 位 ROM 文件。每个字的位 15 是观察有效位，位 14 至 13
固定为零，位 12 至 0 是无符号 ADC 码。实际交错观察长度分别为 458、408、372、
780 个物理拍，剩余 ROM 字固定为零。物理拍 `32k+p` 保存相位 `p` 的第 `k` 个样本。
生成器拒绝重复拍、观察空洞、超出 13 位的码和超过 1024 拍的工况。

规则按源码顺序为：

1. 阈值 1504，连续数 1
2. 阈值 1504，连续数 4
3. 阈值 1536，连续数 4
4. 阈值 1696，连续数 1

延迟按源码顺序为 0、8、16、24、32、48、64、96、128、256 个物理拍。
回放顺序为工况、相位、规则、延迟，共 `4 × 32 × 4 × 10 = 5120` 条记录。

## UART 契约

UART 为 1,000,000 baud、8N1。12 MHz 下每位严格保持 12 个数字时钟。流开头只发送
一次八字节 ASCII 帧头 `PL20v001`，随后连续发送 5120 条 16 字节记录。多字节字段
使用大端顺序，字节在线上传输时最低位先发。

| 字节 | 字段 |
|---|---|
| 0–3 | 工况 ID |
| 4 | 相位 0–31 |
| 5 | 规则索引 0–3 |
| 6–7 | 断电延迟物理拍数 |
| 8–9 | 首次报警物理拍，未发生为 `0xffff` |
| 10–11 | 首次 `cut_active` 物理拍，未发生为 `0xffff` |
| 12 | 观察窗口结束时的 `run_length` |
| 13 | 位 0 `alarm`，位 1 `overflow`，位 2 曾出现 `first_trip`，位 3 `cut_active`，高四位为零 |
| 14 | `first_index` |
| 15 | 本相位接受的有效样本数 |

每条记录发送期间实验状态暂停。下一条记录重新执行 `arm`，因此 UART 时间不会推进
报警器的实验观察窗口。最后一条记录发送完毕后 TX 永久保持空闲高电平。

## 离线复算

以下模板不包含设备操作。工具不在 `PATH` 时使用明确路径：

```text
node fpga/generate.mjs --check fpga
python -B fpga/bench.py rtl --iv-root <Icarus-root>
python -B fpga/bench.py synth --yosys <yosys>
python -B fpga/bench.py gates --iv-root <Icarus-root>
python -B fpga/bench.py route --nextpnr <nextpnr> --icepack <icepack> --pnr-root <YoWASP-package-root>
python -B fpga/test_bench.py
```

`bench.py all` 顺序执行生成核对、RTL 全串口回放、通用网表全串口回放、iCE40 综合、
种子 1、2、3 的布局布线和 IcePack 位流生成，然后更新 `implementation.json`。
Icarus 和 YoWASP 的工作文件与缓存只放在 ASCII 系统临时目录，保留的证据只写入
`out/fpga/`。

## 适用边界

12 MHz 只是数字时序回放缩放，不代表满足 `100 kHz × 512` 的真实设备采样时钟。
本结果也不代表实板、功耗、时钟容差、模拟前端、UART 电气质量、外部开关延迟或
机械器件已经验证。PCF 在任何实板使用前仍须由人工核对板卡版本和接线。
