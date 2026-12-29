`default_nettype none
// Append after pl20_parser. A header or parser error discards a partial
// group. The upstream parser establishes the order of the ten delays.
module consistency (
  input wire clk,
  input wire reset,
  input wire restart,
  input wire record_valid,
  input wire [4:0] final_run_length,
  input wire [7:0] valid_samples,
  input wire [15:0] first_alarm_tick,
  input wire [7:0] first_index,
  input wire [7:0] flags,
  output reg mismatch_pulse,
  output reg group_valid,
  output reg [4:0] group_mask,
  output reg [3:0] first_difference
);
  // flags[3] and cut_tick can change with the delay. The other fields
  // describe one uninterrupted conversion shared by all ten records.
  wire [39:0] current={flags[2:0],first_index,first_alarm_tick,valid_samples,final_run_length};
  reg [39:0] base;
  reg [3:0] count;
  reg [4:0] seen;
  wire [39:0] different=base^current;
  wire [4:0] fields={|different[39:37],|different[36:29],|different[28:13],
                     |different[12:5],|different[4:0]};
  always @(posedge clk) begin
    mismatch_pulse<=0;
    group_valid<=0;
    if(reset||restart)begin
      base<=0;
      count<=0;
      seen<=0;
      group_mask<=0;
      first_difference<=0;
    end else if(record_valid)begin
      if(count==0)begin
        base<=current;
        seen<=0;
        first_difference<=0;
        count<=1;
      end else begin
        if(seen==0&&fields!=0)begin
          first_difference<=count;
          mismatch_pulse<=1;
        end
        seen<=seen|fields;
        if(count==9)begin
          group_valid<=1;
          group_mask<=seen|fields;
          count<=0;
        end else count<=count+1'b1;
      end
    end
  end
endmodule
`default_nettype wire
