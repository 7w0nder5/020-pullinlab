`default_nettype none
// P1A10 is SG48 pin 44, a global clock input. CLK51 is supplied externally.
// RUN and ADC must meet the same rising edge at the package pins.
module live_board(input wire CLK51,RUN,input wire [12:0] ADC,
                  output wire TX,LEDR_N);
  wire clk,run,overrun;
  wire [12:0] adc;
  SB_GB_IO #(.PIN_TYPE(6'b000001)) clock_in(
    .PACKAGE_PIN(CLK51),.GLOBAL_BUFFER_OUTPUT(clk));
  SB_IO #(.PIN_TYPE(6'b000000)) input_reg[13:0](
    .PACKAGE_PIN({RUN,ADC}),.INPUT_CLK(clk),.CLOCK_ENABLE(1'b1),.D_IN_0({run,adc}));
  live_core core(.clk(clk),.run(run),.adc(adc),.tx(TX),.overrun(overrun));
  assign LEDR_N=!overrun;
endmodule

module sweep_board(input wire CLK51,RUN,output wire TX,LEDR_N);
  wire clk,run,overrun;
  SB_GB_IO #(.PIN_TYPE(6'b000001)) clock_in(
    .PACKAGE_PIN(CLK51),.GLOBAL_BUFFER_OUTPUT(clk));
  SB_IO #(.PIN_TYPE(6'b000000)) input_reg(
    .PACKAGE_PIN(RUN),.INPUT_CLK(clk),.CLOCK_ENABLE(1'b1),.D_IN_0(run));
  sweep_core core(.clk(clk),.run(run),.tx(TX),.overrun(overrun));
  assign LEDR_N=!overrun;
endmodule
`default_nettype wire
