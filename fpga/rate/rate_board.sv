`default_nettype none
// The core sees the PLL output, never a fabric-generated or gated clock.
module rate_board(input wire CLK,output wire TX);
  wire clk54, locked;
  SB_PLL40_PAD #(
    .FEEDBACK_PATH("SIMPLE"),.DIVR(4'b0000),.DIVF(7'b1000111),
    .DIVQ(3'b100),.FILTER_RANGE(3'b001)
  ) pll(.PACKAGEPIN(CLK),.RESETB(1'b1),.BYPASS(1'b0),
        .PLLOUTCORE(clk54),.LOCK(locked));
  rate_system core(.clk(clk54),.locked(locked),.tx(TX));
endmodule

module rate_system(input wire clk,input wire locked,output reg tx);
  // Asynchronous assertion on loss of lock, synchronous reset release.
  reg [3:0] startup=0;
  always @(posedge clk or negedge locked)
    if(!locked) startup<=0;
    else startup<={startup[2:0],1'b1};
  wire reset=!startup[3];

  wire [127:0] payload;
  wire valid,finished;
  reg active,header;
  wire ready=!active && !header && !reset;
  rate_engine source(.clk(clk),.reset(reset),.record_valid(valid),
    .record_ready(ready),.record_data(payload),.finished(finished));

  // A separate shift register lets the next observation run during TX.
  // PL20v001, MSB byte first, LSB bit first, 1 Mbaud at 54 MHz.
  reg [127:0] buffer;
  reg shift_byte;
  reg [7:0] octet;
  reg [4:0] bytes_left;
  reg [5:0] clocks_left;
  reg [3:0] bit_index;
  wire [127:0] packet=header ? {64'h504c323076303031,64'b0} : payload;
  // Decode one clock early so the 128-bit shift enable has a full period.
  always @(posedge clk) begin
    shift_byte<=active && bit_index==9 && clocks_left==1;
    if(!active && (header || valid)) buffer<=packet;
    else if(shift_byte) buffer<=buffer<<8;
  end
  always @(posedge clk) begin
    if(reset) begin
      tx<=1; active<=0; header<=1;
      clocks_left<=0; bit_index<=0; bytes_left<=0;
    end else if(!active) begin
      tx<=1;
      if(header || valid) begin
        header<=0; active<=1;
        octet<=packet[127:120];
        bytes_left<=header ? 8 : 16;
        bit_index<=0; clocks_left<=53; tx<=0;
      end
    end else if(clocks_left!=0) clocks_left<=clocks_left-1'b1;
    else begin
      clocks_left<=53;
      if(bit_index==9) begin
        bytes_left<=bytes_left-1'b1;
        if(bytes_left==1) active<=0;
        else begin
          tx<=0; bit_index<=0;
          octet<=buffer[119:112];
        end
      end else begin
        tx<=bit_index==8 ? 1'b1 : octet[0];
        octet<=octet>>1;
        bit_index<=bit_index+1'b1;
      end
    end
  end
endmodule
`default_nettype wire
