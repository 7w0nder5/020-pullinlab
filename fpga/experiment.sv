`default_nettype none
module experiment (
  input  wire         clk,
  input  wire         reset,
  output reg          record_valid,
  input  wire         record_ready,
  output reg  [127:0] record_data,
  output reg          finished
);
  `include "generated.vh"

  localparam [2:0] ST_RESET=0, ST_ARM=1, ST_PRIME=2, ST_RUN=3,
                   ST_FLUSH=4, ST_HOLD=5, ST_DONE=6;
  localparam [15:0] ABSENT=16'hffff;

  reg [2:0] state;
  reg [1:0] case_index;
  reg [4:0] phase_index;
  reg [1:0] rule_index;
  reg [3:0] delay_index;
  reg [9:0] tick;
  reg [15:0] first_alarm_tick;
  reg [15:0] first_cut_tick;
  reg saw_first_trip;
  reg [7:0] valid_samples;

  reg [15:0] case_9 [0:1023];
  reg [15:0] case_171 [0:1023];
  reg [15:0] case_173 [0:1023];
  reg [15:0] case_23248 [0:1023];
  reg [15:0] data_9, data_171, data_173, data_23248;
  initial begin
    $readmemh("case_000000009.hex",case_9);
    $readmemh("case_000000171.hex",case_171);
    $readmemh("case_000000173.hex",case_173);
    $readmemh("case_000023248.hex",case_23248);
  end

  wire [9:0] rom_address = state==ST_RUN ? tick+10'd1 : 10'd0;
  always @(posedge clk) begin
    data_9 <= case_9[rom_address];
    data_171 <= case_171[rom_address];
    data_173 <= case_173[rom_address];
    data_23248 <= case_23248[rom_address];
  end
  reg [15:0] rom_word;
  always @* begin
    case(case_index)
      2'd0: rom_word=data_9;
      2'd1: rom_word=data_171;
      2'd2: rom_word=data_173;
      default: rom_word=data_23248;
    endcase
  end

  wire controller_reset = state==ST_RESET;
  wire controller_arm = state==ST_ARM;
  wire sample_valid = state==ST_RUN && rom_word[15] && tick[4:0]==phase_index;
  wire [12:0] sample_code = rom_word[12:0];
  wire [12:0] selected_threshold = generated_threshold(rule_index);
  wire [3:0] selected_hold = generated_hold_minus_one(rule_index);
  wire [8:0] selected_delay = generated_delay(delay_index);
  wire [9:0] selected_length = generated_case_length(case_index);
  wire [31:0] selected_id = generated_case_id(case_index);
  wire [4:0] run_length;
  wire alarm, first_trip, overflow, cut_active;
  wire [7:0] first_index;

  cutoff_controller controller(
    .clk(clk),.reset(controller_reset),.arm(controller_arm),
    .hold_minus_one(selected_hold),.threshold(selected_threshold),
    .valid(sample_valid),.sample(sample_code),.delay_ticks(selected_delay),
    .run_length(run_length),.alarm(alarm),.first_trip(first_trip),
    .first_index(first_index),.overflow(overflow),.cut_active(cut_active));

  wire [15:0] previous_tick = {6'd0,tick}-16'd1;
  wire [15:0] final_alarm_tick = first_trip ? previous_tick : first_alarm_tick;
  wire [15:0] final_cut_tick = cut_active && first_cut_tick==ABSENT ? previous_tick : first_cut_tick;
  wire final_saw_first = saw_first_trip || first_trip;
  wire [7:0] final_flags = {4'd0,cut_active,final_saw_first,overflow,alarm};

  always @(posedge clk) begin
    if(reset) begin
      state<=ST_RESET;
      case_index<=0;
      phase_index<=0;
      rule_index<=0;
      delay_index<=0;
      tick<=0;
      first_alarm_tick<=ABSENT;
      first_cut_tick<=ABSENT;
      saw_first_trip<=0;
      valid_samples<=0;
      record_valid<=0;
      record_data<=0;
      finished<=0;
    end else begin
      case(state)
        ST_RESET: state<=ST_ARM;
        ST_ARM: begin
          tick<=0;
          first_alarm_tick<=ABSENT;
          first_cut_tick<=ABSENT;
          saw_first_trip<=0;
          valid_samples<=0;
          record_valid<=0;
          state<=ST_PRIME;
        end
        ST_PRIME: state<=ST_RUN;
        ST_RUN: begin
          if(first_trip && first_alarm_tick==ABSENT) begin
            first_alarm_tick<=previous_tick;
            saw_first_trip<=1;
          end
          if(cut_active && first_cut_tick==ABSENT)first_cut_tick<=previous_tick;
          if(sample_valid)valid_samples<=valid_samples+1'b1;
          tick<=tick+1'b1;
          if(tick+1'b1==selected_length)state<=ST_FLUSH;
        end
        ST_FLUSH: begin
          record_data<={selected_id,{3'd0,phase_index},{6'd0,rule_index},
            {7'd0,selected_delay},final_alarm_tick,final_cut_tick,
            {3'd0,run_length},final_flags,first_index,valid_samples};
          record_valid<=1;
          state<=ST_HOLD;
        end
        ST_HOLD: if(record_ready) begin
          record_valid<=0;
          if(delay_index!=4'd9)delay_index<=delay_index+1'b1;
          else begin
            delay_index<=0;
            if(rule_index!=2'd3)rule_index<=rule_index+1'b1;
            else begin
              rule_index<=0;
              if(phase_index!=5'd31)phase_index<=phase_index+1'b1;
              else begin
                phase_index<=0;
                if(case_index!=2'd3)case_index<=case_index+1'b1;
                else begin finished<=1; state<=ST_DONE; end
              end
            end
          end
          if(!(case_index==2'd3 && phase_index==5'd31 && rule_index==2'd3 && delay_index==4'd9))
            state<=ST_ARM;
        end
        ST_DONE: begin record_valid<=0; finished<=1; end
        default: state<=ST_RESET;
      endcase
    end
  end
endmodule
`default_nettype wire
