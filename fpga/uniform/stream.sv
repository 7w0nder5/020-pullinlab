`default_nettype none
// 51.2 MHz in, nominal 6 Mbaud 8N1 out. The divider affects TX only.
// One 24-bit message and CRC-4 per packet. No packet queue or backpressure.
module event_tx(input wire clk,run,send,input wire [23:0] data,
                output reg tx,output reg overrun);
  reg [23:0] body,scan;
  reg [3:0] crc;
  reg [4:0] pending;
  reg [39:0] bits;
  reg [5:0] left;
  reg [3:0] timer,frac;
  wire feedback=crc[3]^scan[23];
  wire [27:0] payload={body,crc};
  function automatic [9:0] uart(input [7:0] value);
    uart={1'b1,value,1'b0};
  endfunction
  wire [39:0] packet={uart({1'b0,payload[6:0]}),uart({1'b0,payload[13:7]}),
                      uart({1'b0,payload[20:14]}),uart({1'b1,payload[27:21]})};
  // Separate the checksum and shift enables. Decode high-fanout
  // strobes one edge early so the shift register sees only two flags.
  reg busy,load,shift;
  always @(posedge clk) begin
    load<=run && pending==2;
    shift<=run && left!=0 && timer==1;
    if(load) bits<=packet>>1;
    else if(shift) bits<=bits>>1;
    if(!run) begin
      pending<=0; busy<=0; overrun<=0;
    end else if(send && !busy) begin
      body<=data; scan<=data; crc<=0; pending<=25; busy<=1;
    end else begin
      if(send) overrun<=1;
      if(pending!=0) pending<=pending-1'b1;
      if(pending>1) begin
        crc<={crc[2:0],1'b0}^(feedback ? 4'h3 : 4'h0);
        scan<=scan<<1;
      end
      if(left==1 && timer==0) busy<=0;
    end
  end
  always @(posedge clk) begin
    if(!run) begin left<=0; tx<=1; timer<=0; end
    else if(load) begin
      left<=40; tx<=0;
      // ceil(128*k/15) clocks for k bits. First bit takes nine.
      timer<=8; frac<=7;
    end else if(left!=0) begin
      if(timer!=0) timer<=timer-1'b1;
      else begin
        left<=left-1'b1;
        tx<=left==1 ? 1'b1 : bits[0];
        timer<=frac>=7 ? 8 : 7;
        frac<=frac>=7 ? frac-7 : frac+8;
      end
    end
  end
endmodule

// Input pins are registered in the board wrapper. Every sample belongs
// to exactly one non-overlapping 512-word window, including word 511.
module live_core(input wire clk,run,input wire [12:0] adc,
                 output wire tx,output wire overrun);
  reg high,active;
  reg [8:0] pos,first;
  reg [1:0] streak;
  reg [12:0] number;
  reg found,send;
  reg [23:0] data;
  wire trip=high && &streak;
  always @(posedge clk) begin
    active<=run;
    high<=adc>=13'd1504;
    send<=0;
    if(!active) begin
      pos<=0; found<=0; first<=0; number<=0; streak<=0;
    end else begin
      pos<=pos+1'b1;
      if(&pos) begin
        data<={1'b1,number,found|trip,found ? first : trip ? pos : 9'b0};
        number<=number+1'b1;
        send<=1; found<=0; first<=0; streak<=0;
      end else begin
        if(!high) streak<=0;
        else if(!trip) streak<=streak+1'b1;
        if(trip && !found) begin found<=1; first<=pos; end
      end
    end
  end
  event_tx link(.clk(clk),.run(run),.send(send),.data(data),.tx(tx),.overrun(overrun));
endmodule

// Fixed experiment. All interleaved ROM words enter on consecutive clocks.
// The original per-phase rule is applied to only one word out of 32.
module sweep_core(input wire clk,run,output wire tx,output wire overrun);
  `include "generated.vh"
  reg [15:0] m0[0:1023],m1[0:1023],m2[0:1023],m3[0:1023];
  initial begin
    $readmemh("case_000000009.hex",m0);
    $readmemh("case_000000171.hex",m1);
    $readmemh("case_000000173.hex",m2);
    $readmemh("case_000023248.hex",m3);
  end
  reg [9:0] tick;
  reg [8:0] group_id;
  reg [3:0] slot;
  reg done;
  wire [1:0] scenario=group_id[8:7];
  wire [4:0] phase=group_id[6:2];
  wire [1:0] rule=group_id[1:0];
  wire [9:0] length=generated_case_length(scenario);
  reg last, final_slot;
  reg [9:0] deadline, window_ticks, penultimate;
  reg [8:0] requested_delay;
  always @(posedge clk) begin
    last<=run && tick==penultimate;
    final_slot<=slot==9;
    penultimate<=length-2;
    if(!run) begin
      tick<=0; slot<=0; group_id<=0; done<=0;
    end else if(!done) begin
      if(last) begin
        tick<=0;
        if(final_slot) begin
          slot<=0; group_id<=group_id+1'b1;
          if(&group_id) done<=1;
        end else slot<=slot+1'b1;
      end else tick<=tick+1'b1;
    end
    // Register both operands before subtraction. For ticks 0 and 1
    // the longest delay (256) fits even in the shortest window (372).
    window_ticks<=length;
    requested_delay<=generated_delay(slot);
    deadline<=window_ticks-{1'b0,requested_delay};
  end

  reg [15:0] a,b,c,d;
  reg [12:0] word,th0,th1;
  reg [1:0] bank;
  reg high;
  reg [2:0] valid,ends,fits,one;
  reg [4:0] index0,index1,index2;
  always @(posedge clk) begin
    a<=m0[tick]; b<=m1[tick]; c<=m2[tick]; d<=m3[tick];
    bank<=scenario;
    case(bank)
      0: word<=a[12:0];
      1: word<=b[12:0];
      2: word<=c[12:0];
      3: word<=d[12:0];
    endcase
    th0<=generated_threshold(rule); th1<=th0;
    high<=word>=th1;
    if(!run) begin valid<=0; ends<=0; end
    else begin
      valid<={valid[1:0],!done && tick[4:0]==phase};
      ends<={ends[1:0],!done && last};
    end
    fits<={fits[1:0],tick<2 || tick<deadline};
    one<={one[1:0],generated_hold_minus_one(rule)==0};
    index0<=tick[9:5]; index1<=index0; index2<=index1;
  end

  reg [12:0] number;
  reg [2:0] streak;
  reg [4:0] first;
  reg found,cut,send;
  reg [23:0] data;
  wire [2:0] limit=one[2] ? 1 : 4;
  wire [2:0] next_run=!valid[2] ? streak : !high ? 0 :
                      streak==limit ? streak : streak+1'b1;
  wire trip=valid[2] && high && next_run==limit && !found;
  always @(posedge clk) begin
    send<=0;
    if(!run || ends[2]) begin
      if(run) begin
        send<=1;
        data<={1'b0,number,found|trip,cut|(trip & fits[2]),next_run,trip ? index2 : first};
      end
      number<=run ? number+1'b1 : 0;
      streak<=0; found<=0; cut<=0; first<=0;
    end else begin
      streak<=next_run;
      if(trip) begin found<=1; first<=index2; cut<=fits[2]; end
    end
  end
  event_tx link(.clk(clk),.run(run),.send(send),.data(data),.tx(tx),.overrun(overrun));
endmodule
`default_nettype wire
