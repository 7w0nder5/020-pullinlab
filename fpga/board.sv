`default_nettype none
module board(input wire CLK, output wire TX);
  localparam [63:0] HEADER=64'h504c323076303031;
  reg [3:0] powerup=0;
  always @(posedge CLK)if(!powerup[3])powerup<=powerup+1'b1;
  wire reset=!powerup[3];

  wire record_valid,finished;
  reg record_ready;
  wire [127:0] record_data;
  experiment source(.clk(CLK),.reset(reset),.record_valid(record_valid),
    .record_ready(record_ready),.record_data(record_data),.finished(finished));

  reg sending;
  reg header_sent;
  reg record_active;
  reg record_consumed;
  reg [127:0] shift;
  reg [7:0] byte_data;
  reg [4:0] bytes_left;
  reg [3:0] bit_index;
  reg [3:0] bit_tick;
  reg tx_reg;
  assign TX=tx_reg;

  always @(posedge CLK) begin
    record_ready<=0;
    if(reset) begin
      sending<=0;
      header_sent<=0;
      record_active<=0;
      record_consumed<=0;
      shift<=0;
      byte_data<=0;
      bytes_left<=0;
      bit_index<=0;
      bit_tick<=0;
      tx_reg<=1;
    end else if(!sending) begin
      tx_reg<=1;
      bit_index<=0;
      bit_tick<=0;
      if(record_consumed) begin
        if(!record_valid)record_consumed<=0;
      end else if(!header_sent) begin
        shift<={HEADER,64'd0};
        byte_data<=HEADER[63:56];
        bytes_left<=8;
        record_active<=0;
        sending<=1;
      end else if(record_valid) begin
        shift<=record_data;
        byte_data<=record_data[127:120];
        bytes_left<=16;
        record_active<=1;
        sending<=1;
      end
    end else begin
      if(bit_tick==0) begin
        case(bit_index)
          0: tx_reg<=0;
          9: tx_reg<=1;
          default: tx_reg<=byte_data[bit_index-1'b1];
        endcase
      end
      if(bit_tick==11) begin
        bit_tick<=0;
        if(bit_index==9) begin
          bit_index<=0;
          bytes_left<=bytes_left-1'b1;
          if(bytes_left==1) begin
            sending<=0;
            if(record_active)begin record_ready<=1; record_consumed<=1; end
            else header_sent<=1;
          end else begin
            shift<=shift<<8;
            byte_data<=shift[119:112];
          end
        end else bit_index<=bit_index+1'b1;
      end else bit_tick<=bit_tick+1'b1;
    end
  end
endmodule
`default_nettype wire
