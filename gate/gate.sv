`default_nettype none
// One restoring-division digit. The trial remainder needs one guard bit.
module gate_digit(input wire [13:0] rem,input wire bit_in,input wire [13:0] divisor,
  output wire take,output wire [13:0] next_rem);
  wire [14:0] trial={rem,bit_in};
  assign take=trial>={1'b0,divisor};
  assign next_rem=take?trial-{1'b0,divisor}:trial;
endmodule

module gate_divider(input wire clk,reset,start,input wire [12:0] ticks,
  input wire [5:0] tail,input wire [13:0] rc,output wire [13:0] width);
  reg [23:0] shift;
  reg [13:0] rem,divisor;
  reg [4:0] steps;
  wire [13:0] count={1'b0,ticks}+{8'd0,tail};
  wire take;
  wire [13:0] next_rem;
  gate_digit step(rem,shift[23],divisor,take,next_rem);
  wire [24:0] rounded={1'b0,shift}+(rem!=0);
  assign width=(divisor==0||rounded>8192)?14'h3fff:rounded[13:0];
  always @(posedge clk)begin
    if(reset)begin
      shift<=0;
      divisor<=0;
      rem<=0;
      steps<=0;
    end else if(start)begin
      shift<={count,10'b0};
      rem<=0;
      divisor<=rc;
      steps<=24;
    end else if(steps!=0)begin
      shift<={shift[22:0],take};
      rem<=next_rem;
      steps<=steps-1'b1;
    end
  end
endmodule

// The caller supplies a qualified rest level. After reset or completion,
// low must be sampled before a new high can admit another transaction.
module gate_control(input wire clk,reset,valid,rest,cancel,
  input wire [12:0] ticks,input wire [14:0] mv,input wire [2:0] profile,
  input wire [13:0] width,input wire lut_ready,lut_response,lut_bad,lut_proved,
  input wire [14:0] lut_limit,output wire ready,launch,lookup,
  output reg [2:0] saved_profile,output reg [14:0] saved_mv,
  output wire drive,output reg done,output reg [2:0] status,
  output reg [13:0] checked_width,output reg [14:0] limit,
  output reg [12:0] delivered,output reg [13:0] age
`ifdef FORMAL
  ,output wire [2:0] monitor_state,output wire [12:0] monitor_wanted
`endif
  );
  localparam LOCKED=0,ARMED=1,DIVIDE=2,PENDING=3,ON=4;
  reg [2:0] state;
  reg [12:0] wanted;
`ifdef FORMAL
  assign monitor_state=state;
  assign monitor_wanted=wanted;
`endif
  assign ready=state==ARMED && rest && !cancel && !reset;
  assign launch=ready&&valid;
  assign drive=state==ON;
  wire malformed=width==0||width>8192||wanted==0||saved_mv==0||saved_mv>24000;
  assign lookup=state==DIVIDE && age==24 && !reset && !cancel && !malformed && lut_ready;
  always @(posedge clk)begin
    done<=0;
    status<=0;
    if(reset)begin
      state<=LOCKED;
      age<=0;
      wanted<=0;
      saved_mv<=0;
      saved_profile<=0;
      delivered<=0;
      limit<=0;
      checked_width<=0;
    end else case(state)
      LOCKED: if(!rest)state<=ARMED;
      ARMED: if(launch)begin
        age<=0;
        wanted<=ticks;
        saved_mv<=mv;
        saved_profile<=profile;
        delivered<=0;
        limit<=0;
        checked_width<=0;
        state<=DIVIDE;
      end
      DIVIDE: begin
        age<=age+1'b1;
        if(cancel)begin
          done<=1;
          status<=4;
          state<=LOCKED;
        end else if(age==24)begin
          checked_width<=width;
          if(malformed||!lut_ready)begin
            done<=1;
            status<=malformed?3:5;
            state<=LOCKED;
          end else state<=PENDING;
        end
      end
      PENDING: begin
        age<=age+1'b1;
        if(cancel||age>=52)begin
          done<=1;
          status<=cancel?4:5;
          state<=LOCKED;
        end else if(lut_response)begin
          limit<=lut_limit;
          if(lut_bad||!lut_proved||saved_mv>lut_limit)begin
            done<=1;
            status<=lut_bad?3:2;
            state<=LOCKED;
          end else begin
            delivered<=1;
            state<=ON;
          end
        end
      end
      ON: begin
        age<=age+1'b1;
        if(delivered>=wanted||cancel)begin
          done<=1;
          status<=delivered>=wanted?1:4;
          state<=LOCKED;
        end else delivered<=delivered+1'b1;
      end
      default: state<=LOCKED;
    endcase
  end
endmodule

module gate_core(input wire clk,reset,valid,rest,cancel,input wire [2:0] profile,input wire [12:0] ticks,
  input wire [5:0] tail,input wire [13:0] rc,input wire [14:0] mv,
  output wire ready,drive,done,output wire [2:0] status,output wire [13:0] width,
  output wire [14:0] limit,output wire [12:0] delivered,output wire [13:0] age);
  wire launch,lookup,lut_ready,lut_response,lut_bad,lut_proved;
  wire [4:0] latency;
  wire [2:0] saved_profile;
  wire [14:0] saved_mv,lut_limit;
  wire [13:0] rounded;
  gate_divider ticks_to_width(clk,reset||cancel,launch,ticks,tail,rc,rounded);
  packed_core table_core(clk,reset||cancel,lookup,saved_profile,rounded,saved_mv,
    lut_ready,lut_response,lut_bad,lut_limit,lut_proved,latency);
  gate_control ctl(clk,reset,valid,rest,cancel,ticks,mv,profile,rounded,
    lut_ready,lut_response,lut_bad,lut_proved,lut_limit,ready,launch,lookup,
    saved_profile,saved_mv,drive,done,status,width,limit,delivered,age);
endmodule
`default_nettype wire
