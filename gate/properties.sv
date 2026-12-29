`default_nettype none
module digit_properties(input wire [13:0] r,d,input wire x,
  input wire [12:0] ticks,input wire [5:0] tail,
  output wire remainder,identity,range_safe);
  wire [13:0] y;
  wire take;
  gate_digit dut(r,x,d,take,y);
  wire good=d!=0&&r<d;
  assign remainder=!good||y<d;
  assign identity=!good||{r,x}=={1'b0,y}+(take?{1'b0,d}:15'd0);
  wire [13:0] total={1'b0,ticks}+tail;
  assign range_safe=total<=8254 && {total,10'd0}==((ticks+tail)*1024);
endmodule

module driver_properties(input wire clk,reset,valid,rest,cancel,
  input wire [12:0] ticks,input wire [14:0] mv,input wire [2:0] profile,
  input wire [13:0] width,input wire lut_ready,lut_response,lut_bad,lut_proved,
  input wire [14:0] lut_limit,output wire reset_safe,entry,progress,stop,
  output wire locked,arm,capture,timeout,cancellation,checked);
  wire ready,launch,lookup,drive,done;
  wire [2:0] saved_profile,status,state;
  wire [14:0] saved_mv,limit;
  wire [13:0] checked_width,age;
  wire [12:0] delivered,wanted;
  gate_control dut(clk,reset,valid,rest,cancel,ticks,mv,profile,width,lut_ready,lut_response,lut_bad,
    lut_proved,lut_limit,ready,launch,lookup,saved_profile,saved_mv,drive,done,status,
    checked_width,limit,delivered,age,state,wanted);
  reg was_drive,was_cancel,was_reset,was_rest,was_launch,was_lookup,permit;
  reg [2:0] last_state,last_profile;
  reg [12:0] count,prior_wanted,last_ticks;
  reg [14:0] last_mv,threshold;
  reg [13:0] last_width,prior_age;
  always @(posedge clk)begin
    was_drive<=drive;
    was_cancel<=cancel;
    was_reset<=reset;
    was_rest<=rest;
    was_launch<=launch;
    was_lookup<=lookup;
    last_state<=state;
    last_profile<=profile;
    last_ticks<=ticks;
    count<=delivered;
    prior_wanted<=wanted;
    last_mv<=mv;
    last_width<=width;
    prior_age<=age;
    threshold<=lut_limit;
    permit<=lut_response&&!lut_bad&&lut_proved&&saved_mv<=lut_limit;
  end
  assign reset_safe=!was_reset||(!drive&&!done&&!ready&&delivered==0&&state==0);
  assign entry=was_drive||!drive||
    (!was_reset&&!was_cancel&&last_state==3&&prior_age<52&&permit&&limit==threshold&&delivered==1);
  assign progress=was_reset||was_cancel||!was_drive||count>=prior_wanted||
    (drive&&!done&&delivered==count+1'b1&&wanted==prior_wanted);
  assign stop=was_reset||!was_drive||count<prior_wanted||
    (!drive&&done&&status==1&&state==0&&delivered==count);
  assign locked=last_state!=0||state==(was_rest||was_reset?0:1);
  assign arm=!ready||(!reset&&!cancel&&rest&&state==1);
  assign capture=!was_launch||(state==2&&wanted==last_ticks&&saved_profile==last_profile&&saved_mv==last_mv&&
                               delivered==0&&checked_width==0&&age==0&&limit==0);
  assign timeout=last_state!=3||was_reset||was_cancel||prior_age<52||
    (!drive&&done&&state==0&&status==5);
  assign cancellation=!was_cancel||!drive;
  assign checked=!was_lookup||(state==3&&last_state==2&&prior_age==24&&checked_width==last_width&&
                              last_width>0&&last_width<=8192&&saved_mv>0&&saved_mv<=24000&&wanted>0);
endmodule
`default_nettype wire
