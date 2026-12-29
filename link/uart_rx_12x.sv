`default_nettype none
// Fixed-rate 1 Mbaud UART receiver for the existing 12 MHz PL20v001 stream.
// The input passes through two synchronizer registers. A low level must still
// be present six clocks after detection before the start bit is accepted.
module uart_rx_12x (
  input  wire       clk,
  input  wire       reset,
  input  wire       rx,
  output reg        byte_valid,
  output reg  [7:0] byte_data,
  output reg        framing_error,
  output reg        start_error
`ifdef FORMAL
  ,output wire      formal_invariant
`endif
);
  localparam [2:0] ST_IDLE=3'd0, ST_START=3'd1, ST_DATA=3'd2,
                   ST_STOP=3'd3, ST_WAIT_IDLE=3'd4;

  reg rx_meta,rx_sync;
  reg [2:0] state;
  reg [3:0] sample_count;
  reg [2:0] bit_index;
  reg [7:0] shift;

`ifdef FORMAL
  assign formal_invariant = state<=ST_WAIT_IDLE && sample_count<=4'd11 &&
    bit_index<=3'd7 && !(byte_valid&&framing_error) &&
    !(byte_valid&&start_error) && !(framing_error&&start_error);
`endif

  always @(posedge clk) begin
    if(reset) begin
      rx_meta<=1'b1;
      rx_sync<=1'b1;
      state<=ST_IDLE;
      sample_count<=0;
      bit_index<=0;
      shift<=0;
      byte_valid<=0;
      byte_data<=0;
      framing_error<=0;
      start_error<=0;
    end else begin
      rx_meta<=rx;
      rx_sync<=rx_meta;
      byte_valid<=0;
      framing_error<=0;
      start_error<=0;
      case(state)
        ST_IDLE: begin
          sample_count<=0;
          bit_index<=0;
          if(!rx_sync) begin
            sample_count<=4'd5;
            state<=ST_START;
          end
        end
        ST_START: begin
          if(sample_count!=0)sample_count<=sample_count-1'b1;
          else if(rx_sync) begin
            start_error<=1'b1;
            state<=ST_IDLE;
          end else begin
            bit_index<=0;
            sample_count<=4'd11;
            state<=ST_DATA;
          end
        end
        ST_DATA: begin
          if(sample_count!=0)sample_count<=sample_count-1'b1;
          else begin
            shift[bit_index]<=rx_sync;
            sample_count<=4'd11;
            if(bit_index==3'd7)state<=ST_STOP;
            else bit_index<=bit_index+1'b1;
          end
        end
        ST_STOP: begin
          if(sample_count!=0)sample_count<=sample_count-1'b1;
          else begin
            byte_data<=shift;
            if(rx_sync) begin
              byte_valid<=1'b1;
              state<=ST_IDLE;
            end else begin
              framing_error<=1'b1;
              state<=ST_WAIT_IDLE;
            end
          end
        end
        ST_WAIT_IDLE: begin
          sample_count<=0;
          if(rx_sync)state<=ST_IDLE;
        end
        default: state<=ST_IDLE;
      endcase
    end
  end
endmodule
`default_nettype wire
