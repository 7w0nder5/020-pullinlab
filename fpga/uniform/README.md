# 外部 51.2 MHz 同步输入与 UART 事件传输

[English](README.en.md) · [在线带宽实验](https://7w0nder5.github.io/7w0nder5/labs/020-uniform.html) · [离线实验](../../docs/uniform.html) · [六份时序与仿真记录](results.json) · [板载时钟方案](../rate/README.md)

## 时钟条件

严格等间隔需要外部同步源。输入时钟 CLK51 标称 51.2 MHz，同步数字总线每个上升沿提供一个 13 位码。一个周期恰为 19,531,250 fs。时钟通过 SB_GB_IO 直达全局网络，数据与 RUN 使用 SB_IO 输入寄存器。没有跳拍、门控时钟或用 UART 反压采样端的路径。原来的 12 MHz 晶振仍在引脚 35，该方案没有使用它。单独使用原板时，请用[原有回放](../rate/README.md)，它的 54 MHz 分数使能只能保证平均步速。

引脚依据 [iCEBreaker v1.0e 原理图](https://github.com/icebreaker-fpga/icebreaker/blob/7ac3d6c14d49333f3d588c4c2785ff4d2ee8614a/hardware/v1.0e/icebreaker-sch.pdf)、[官方 PCF](https://github.com/icebreaker-fpga/icebreaker-verilog-examples/blob/8d0892bf62dd5d8ae59c48c882d9ebebd1cab9c2/icebreaker/icebreaker.pcf) 和 [Lattice 全局时钟输入说明](https://www.latticesemi.com/support/answerdatabase/5/9/5/5951)。芯片为 iCE40UP5K-SG48。

| 信号 | 板上位置 | 封装引脚 |
| --- | --- | --- |
| CLK51 | P1A10 | 44 |
| RUN | P1B9 | 32 |
| ADC[0] 至 ADC[6] | P1A1、2、3、4、7、8、9 | 4、2、47、45、3、48、46 |
| ADC[7] 至 ADC[12] | P1B1、2、3、4、7、8 | 43、38、34、31、42、36 |
| TX、LEDR_N | 串口发送、溢出指示 | 9、11 |

RUN 与数据必须同步。开始前保持 RUN 低至少 8 个时钟，升高后持续运行。拉低会中止正在发送的包并将序号重置，接收端应丢弃残包并重新开始。不能随意在最后一个样本后拉低 RUN，最后一包仍在处理中。外部源需满足引脚电气和建立保持要求。这里没有实测引脚间偏斜、时钟抖动、ADC 转换性能、USB 驱动或主机持续接收能力。板级输入时序尚未签核。

## 连续采集与固定回放

- [live_board](live.pcf) 每 512 个连续样本组成一个 10 µs 窗口。阈值 1504，连续四点达到或超过阈值时，保存首次满足条件的第四个点的位置。窗口边界清除连续计数，因此横跨边界的脉冲会分成两段。起始位置 508 恰能报警，509 已来不及。此模式以每秒十万条的标称速率输出窗口事件，不能还原原始波形。若逐点回传全部数据，光 13 位净载荷就需要 665.6 Mbit/s。
- [sweep_board](sweep.pcf) 用相同外部时钟逐拍读 ROM。使用原实验的 4 个工况、32 个相位、4 个规则和 10 个延迟，全程连续读取 2,583,040 个码。每个相位的判决仍只使用 32 个码中的一个。5,120 个窗口总共占 50.45 ms，不含最后一包的发送尾部。软件按冻结的实验顺序复原全部 81,928 字节并逐字节核对。窗口内切断标志由首次报警与期限比较得出，没有对外输出物理切断信号。

| 顶层 | 逻辑单元 | RAM 块 | 三次布线后的估计上限 MHz | 每包最少空闲拍 |
| --- | ---: | ---: | --- | ---: |
| live_board | 237 | 0 | 56.65 / 58.81 / 58.81 | 170 |
| sweep_board | 414 | 8 | 58.81 / 58.81 / 58.81 | 30 |

布线目标 51.2 MHz，工具报告 51.200657 MHz。三次种子均保留时序失败检查。表中频率是内部路径的离线估计。仿真在输入寄存器之后开始，时钟周期使用整数飞秒表示。

## 四字节包的发送时序

旧版 1 Mbaud 发送 16 字节至少需 160 µs。新版采用标称 6 Mbaud、8N1。每包 40 位，每位取 8 或 9 拍，第 k 位结束在第 ceil(128k/15) 拍。只有发送器的位宽会变化。串口占用 342 拍，最短窗口为 372 拍。25 拍用于计算校验和装载，发送完成还需等到下一拍才接受新事件，故允许的最短请求间隔为 368 拍。过早到达的请求会点亮低有效溢出标志，发送器丢弃该请求。发送器没有队列。

四字节依次以 1、0、0、0 作为最高位。各字节剩余 7 位拼成一个高位在前的 28 位字。字节在线上低位先发。详见[发送器](stream.sv)与[文件解码器](packets.py)。

| 位 | 内容 |
| --- | --- |
| 27 | 1 为连续输入，0 为固定回放 |
| 26:14 | 13 位窗口序号，8191 后回绕到 0 |
| 13 | 当前窗口内是否报警 |
| 12:4 | 连续输入为 9 位首次报警位置。回放为 1 位窗内切断标志、3 位末尾连续计数、5 位首报相位内序号 |
| 3:0 | 前 24 位的 CRC，生成多项式 x⁴ + x + 1，初值与末异或均为 0，高位先算 |

文件解码拒绝错位、校验失败和序号不连续。CRC-4 对多位错误有漏检。连续模式仅凭序号无法识别恰好整圈的丢包或末尾缺包。若需要判定捕获是否完整，须另有起止标记或预期窗口数。

## 第二次请求的采样沿

[逐拍测试台](wave_tb.sv) 给发送器两次相同的 0x123456。第 0 拍接收第一条请求。第 367 拍清除 busy，恰好在这一拍到来的请求仍读到旧值 1，置位 overrun。间隔改成 368 或 372 拍后，第二包的起始位分别落在第 393 和第 397 拍。

在新的仓库副本根目录运行以下命令。仿真会写出 wave.csv 和 wave.vcd，覆盖已有的同名文件。

~~~sh
iverilog -g2012 -I fpga -s wave_tb -o wave.vvp fpga/uniform/stream.sv fpga/uniform/wave_tb.sv
vvp wave.vvp
~~~

三组各记录 760 拍。CSV 的 busy_pre 在上升沿读取，busy 列在同一个沿后 1 fs 读取。这个延迟只用于等待仿真中的非阻塞赋值生效。演示页按这些时序关系绘图，仓库测试核对三个信号的所有翻转位置。

## 从仓库根目录复核

~~~sh
python -B fpga/uniform/test_packets.py
python -B fpga/uniform/build.py rtl
python -B fpga/uniform/build.py all
python -B fpga/uniform/packets.py sweep out/uniform/sweep/rtl.bin --output out/restored.bin
python -B fpga/uniform/packets.py live out/uniform/live/rtl.bin --output out/windows.csv
~~~

第一条仅需 Python。第二条需要 Icarus Verilog。全部重建还需 Yosys、nextpnr-ice40、IcePack 和 Node.js。Windows 下工具路径用法与[旧版脚本](../rate/README.md)一致，参数见 `--help`。输出文件必须尚不存在。解码器只接收二进制文件。

[仿真](stream_tb.sv)在首包中途重启，再按窗口长度独立推算每个起始位，检查每个串口位内的每个时钟、包间空闲和溢出。连续输入覆盖 262,144 个码，含阈值相等、边界处 3 点不足和多次命中。固定回放检查所有 20,480 个传输字节。RTL 和通用 Yosys 功能网表分别执行。测试还核对收发时钟相差 ±2% 时的理想位中心采样条件，未模拟真实设备的接收实现。
