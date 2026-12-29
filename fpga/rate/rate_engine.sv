`default_nettype none
// 54 MHz single clock. Within a window the k-th physical step is on
// cycle floor((135*k+64)/128). Transport can stall only between windows.
module rate_engine(
  input wire clk, input wire reset,
  output wire record_valid, input wire record_ready,
  output wire [127:0] record_data, output wire finished
);
  `include "generated.vh"
  localparam [2:0] ARM=0, MUX=1, RUN=2, FLUSH=3, HOLD=4, DONE=5, COMPARE=6;
  reg [2:0] state;
  reg [1:0] scenario, rule;
  reg [4:0] phase;
  reg [3:0] delay_slot;
  reg [9:0] address, tick, last_tick, previous;
  reg [7:0] fraction;
  reg [8:0] delay_ticks;
  reg [12:0] threshold;
  reg [3:0] hold_minus_one;
  reg hit, observed;
  reg [4:0] limit;
  reg last_delay, last_frame;
  reg phase_due;
  wire step = state==RUN && !fraction[7];

  // Fetch ahead of the sample edge. All pipeline registers hold on a
  // fractional wait, including when the waiting cycle is next to tick zero.
  reg [15:0] rom0 [0:1023], rom1 [0:1023], rom2 [0:1023], rom3 [0:1023];
  reg [15:0] q0,q1,q2,q3,word;
  initial begin
    $readmemh("case_000000009.hex",rom0);
    $readmemh("case_000000171.hex",rom1);
    $readmemh("case_000000173.hex",rom2);
    $readmemh("case_000023248.hex",rom3);
  end
  always @(posedge clk) begin
    if (state==ARM || state==MUX || state==COMPARE || step) begin
      q0<=rom0[address]; q1<=rom1[address];
      q2<=rom2[address]; q3<=rom3[address];
      hit<=word[12:0]>=threshold;
      observed<=word[15];
      case(scenario)
        0: word<=q0;
        1: word<=q1;
        2: word<=q2;
        3: word<=q3;
      endcase
    end
  end

  wire valid=step && observed && phase_due;
  reg [4:0] run_length;
  reg alarm, first_trip;
  reg [7:0] first_index;
  reg [7:0] samples;
  // Up to 1024 interleaved steps per ROM means at most 32 accepted
  // samples in one phase. Neither count nor index can overflow here.
  wire overflow=1'b0;
  always @(posedge clk) begin
    first_trip<=0;
    if(reset || state==ARM) begin
      run_length<=0;
      alarm<=0;
      first_index<=0;
    end else if(valid) begin
      if(!hit) run_length<=0;
      else begin
        if(run_length!=limit) run_length<=run_length+1'b1;
        if(!alarm && run_length=={1'b0,hold_minus_one}) begin
          first_trip<=1;
          alarm<=1;
          first_index<=samples;
        end
      end
    end
  end

  // Start decrementing on the first enabled step AFTER the alarm.
  // D=0 uses the alarm edge. Capture timestamps one clock later, after
  // the detector and counter have settled. FLUSH drains the final step.
  reg [8:0] remaining;
  wire cut_active=alarm && remaining==0;
  reg [15:0] alarm_time, cut_time;
  always @(posedge clk) begin
    if(reset || state==ARM) begin
      samples<=0;
      alarm_time<=16'hffff;
      cut_time<=16'hffff;
      remaining<=generated_delay(delay_slot);
    end else begin
      if(valid) samples<=samples+1'b1;
      if(step && alarm && remaining!=0) begin
        remaining<=remaining-1'b1;
      end
      if(first_trip) alarm_time<={6'b0,previous};
      if(cut_active && cut_time[15]) cut_time<={6'b0,previous};
    end
  end

  assign finished=state==DONE;
  assign record_valid=state==HOLD;
  assign record_data={generated_case_id(scenario),3'b0,phase,6'b0,rule,
    7'b0,delay_ticks,alarm_time,cut_time,3'b0,run_length,
    4'b0,cut_active,alarm,overflow,alarm,first_index,samples};
  always @(posedge clk) begin
    if(reset) begin
      state<=ARM;
      scenario<=0; phase<=0; rule<=0; delay_slot<=0;
      address<=0; tick<=0; fraction<=64; previous<=0;
    end else case(state)
      ARM: begin
        last_delay<=delay_slot==9;
        last_frame<=delay_slot==9 && &{scenario,phase,rule};
        phase_due<=phase==0;
        limit<={1'b0,generated_hold_minus_one(rule)}+5'd1;
        threshold<=generated_threshold(rule);
        hold_minus_one<=generated_hold_minus_one(rule);
        last_tick<=generated_case_length(scenario)-1'b1;
        delay_ticks<=generated_delay(delay_slot);
        address<=1; tick<=0; fraction<=64;
        state<=MUX;
      end
      MUX: begin address<=2; state<=COMPARE; end
      COMPARE: begin address<=3; state<=RUN; end
      RUN: begin
        // Seven extra clocks for every 128 steps, centered at half a clock.
        fraction<=fraction[7] ? {1'b0,fraction[6:0]} : fraction+8'd7;
        if(step) begin
          phase_due<=tick[4:0]==(phase-5'd1);
          previous<=tick;
          tick<=tick+1'b1;
          address<=address+1'b1;
          if(tick==last_tick) state<=FLUSH;
        end
      end
      FLUSH: state<=HOLD;
      HOLD: if(record_ready) begin
        address<=0;
        state<=last_frame ? DONE : ARM;
        delay_slot<=last_delay ? 0 : delay_slot+1'b1;
        if(last_delay) {scenario,phase,rule}<={scenario,phase,rule}+1'b1;
      end
      DONE: state<=DONE;
      default: begin state<=ARM; address<=0; end
    endcase
  end
endmodule
`default_nettype wire
