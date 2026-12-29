`default_nettype none
module decoder_tb;
  reg clk=0,reset=1,request=0,take=0;
  reg [12:0] first=0,second=0;
  wire ready,response,tail;
  wire [1:0] status;
  wire [15:0] lower,upper;
  decoder dut(clk,reset,request,first,second,ready,response,take,status,tail,lower,upper);
  reg [63:0] expected[0:3636];
  integer fd,bytes,a,b,i,j;
  integer count=0,records=0,tails=0,stalls=0,cycles=0;
  integer errors[0:3];
  task automatic clock_edge;
    begin #1;clk=1;#1;clk=0;#1;cycles=cycles+1;end
  endtask
  task automatic clear;
    begin
      reset=1;request=0;take=0;
      clock_edge();
      if({ready,response}!==0)$fatal(1,"output during reset");
      reset=0;#1;
      if({ready,response}!==2'b10)$fatal(1,"decoder not idle");
    end
  endtask
  task automatic transaction(input [12:0] x,y,input [1:0] reason,
      input [31:0] bounds,input use_tail,input integer wait_count);
    integer n;
    begin
      first=x;second=y;request=1;take=1;#1;
      if({ready,response}!==2'b10)$fatal(1,"request not ready");
      clock_edge();
      // Input changes during every busy interval must have no effect.
      first=~x;second=~y;
      for(n=0;n<3;n=n+1)begin
        if({ready,response}!==2'b00)$fatal(1,"busy %0d",n);
        take=n==1;
        clock_edge();
      end
      for(n=0;n<=wait_count;n=n+1)begin
        if({ready,response,status,tail,lower,upper}!=={2'b01,reason,use_tail,bounds})
          $fatal(1,"pair %0d/%0d expected %h got %h",x,y,
             {2'b01,reason,use_tail,bounds},{ready,response,status,tail,lower,upper});
        take=n==wait_count;
        first=first+1'b1;
        clock_edge();
      end
      if({ready,response}!==2'b10)$fatal(1,"request blocked after transfer");
      count=count+1;
      stalls=stalls+wait_count;
      errors[reason]=errors[reason]+1;
      if(tail)tails=tails+1;
      request=0;
    end
  endtask
  initial begin
    fd=$fopen("expected.bin","rb");
    bytes=$fread(expected,fd);
    $fclose(fd);
    if(bytes!=29096||expected[0]!==64'h504c323044303031)$fatal(1,"bad reference");
    for(i=0;i<4;i=i+1)errors[i]=0;
    // Reset after accept, join, each ROM read, and during output stalls.
    for(i=1;i<=6;i=i+1)begin
      clear();
      first=625;second=1832;request=1;take=0;
      for(j=0;j<i;j=j+1)clock_edge();
    end
    clear();
    for(a=625;a<=1025;a=a+1)for(b=1023;b<=1835;b=b+1)begin
      if(records<3636&&expected[records+1][63:32]=={a[15:0],b[15:0]})begin
        records=records+1;
        transaction(a,b,0,expected[records][31:0],a<=630&&b==1832,records%16);
      end else transaction(a,b,3,0,0,(a+3*b)%127==0?3:0);
    end
    for(i=0;i<=8191;i=i+1)begin
      if(i<625||i>1025)transaction(i,1258,1,0,0,i%3);
      if(i<1023||i>1835)transaction(970,i,2,0,0,i%5);
    end
    transaction(8191,8191,1,0,0,15);
    if(records!=3636||tails!=6||errors[0]!=3636||errors[1]!=7792||errors[2]!=7379||
       errors[3]!=322377||count!=341184)$fatal(1,"incomplete coverage");
    $display("DECODER %0d %0d %0d %0d %0d %0d %0d %0d",cycles,count,errors[0],errors[1],errors[2],errors[3],tails,stalls);
    $finish;
  end
endmodule
`default_nettype wire
