`default_nettype none
module protection(
  input wire [10:0] tag,request,
  input wire [13:0] value,mv,
  input wire [4:0] first,second,
  output wire neutral,clean,single_bit,double_bit,wrong_word,bad_input
);
  wire [10:0] mix;
  assign mix[0]=value[10];
  assign mix[1]=value[4]^value[12];
  assign mix[2]=value[11]^value[12];
  assign mix[3]=value[8];
  assign mix[4]=value[13];
  assign mix[5]=value[2];
  assign mix[6]=value[3];
  assign mix[7]=value[7];
  assign mix[8]=value[1]^value[5];
  assign mix[9]=value[0]^value[9];
  assign mix[10]=value[6];
  wire [24:0] payload={tag^mix,value};
  reg [30:0] word;
  integer i,j,k;
  always @* begin
    word=0;
    k=0;
    for(i=1;i<=30;i=i+1)
      if((i & (i-1))!=0)begin
        word[i-1]=payload[k];
        k=k+1;
      end
    for(j=1;j<=16;j=j*2)
      for(i=1;i<=30;i=i+1)
        if((i & j)!=0 && i!=j)word[j-1]=word[j-1]^word[i-1];
    word[30]=^word[29:0];
  end
  // 31 is an absent flip. The ROM padding tag cannot match a legal request.
  wire [30:0] mask=(31'b1<<first)^(31'b1<<second);
  wire [30:0] received=word^mask;
  wire [4:0] original;
  wire parity;
  guard_columns base(word,original,parity);
  assign neutral=original==0&&!parity;
  wire [4:0] syndrome;
  wire odd,proved;
  wire [2:0] status;
  wire [13:0] limit;
  // Each column output is a reduction XOR over a fixed subset of bits.
  // Therefore columns(word XOR mask) = columns(word) XOR columns(mask).
  // The neutral theorem proves the first summand zero for all payloads.
  guard_columns difference(mask,syndrome,odd);
  guard_decide dut(received,request,mv,syndrome,odd,status,limit,proved);
  wire good=request<1422&&mv<=12000;
  wire match_tag=tag==request;
  wire legal=good&&match_tag&&value<=12000;
  wire identical=first==second;
  wire one=(first==31)^(second==31);
  wire two=!identical&&!one;
  wire correct=limit==value&&proved==(mv<=value);
  wire quiet=limit==0&&!proved;
  assign clean=!(legal&&identical)||(correct&&status==0&&!odd&&syndrome==0);
  assign single_bit=!(legal&&one)||(correct&&status==1&&odd&&
    syndrome==(first==30||second==30 ? 0 : (first==31 ? second : first)+1'b1));
  assign double_bit=!(good&&two)||(quiet&&status==2&&!odd&&syndrome!=0);
  assign wrong_word=!(good&&!two&&!match_tag)||(quiet&&status==3);
  assign bad_input=(!good ? (quiet&&status==4) :
    (two||!match_tag||value<=12000)||(quiet&&status==5));
endmodule

module pipeline_check(
  input wire clk,reset,launch,
  input wire [30:0] received,
  input wire [10:0] request,
  input wire [13:0] mv,
  output wire valid_out,quiet
);
  wire response,odd,proved;
  wire [4:0] syndrome;
  wire [2:0] status;
  wire [13:0] limit;
  guard_pipeline dut(clk,reset,launch,received,request,mv,response,syndrome,odd,status,limit,proved);
  reg active;
  always @(posedge clk)active<=launch&&!reset;
  assign valid_out=active==response;
  assign quiet=response ? (!proved||(status<2&&limit<=12000)) :
    {syndrome,odd,status,limit,proved}==0;
endmodule
`default_nettype wire
