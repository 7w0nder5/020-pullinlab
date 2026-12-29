`default_nettype none
// PL20v001 record parser. The framing header is the only resynchronization
// marker in the existing stream. Any UART, field, or order error therefore
// drops synchronization until another complete PL20v001 header is observed.
module pl20_parser (
  input  wire         clk,
  input  wire         reset,
  input  wire         byte_valid,
  input  wire  [7:0]  byte_data,
  input  wire         framing_error,
  input  wire         start_error,
  output reg          sync_acquired,
  output reg          synced,
  output reg          record_valid,
  output reg  [12:0]  frame_index,
  output reg  [31:0]  case_id,
  output reg  [4:0]   phase,
  output reg  [1:0]   rule,
  output reg  [8:0]   delay_ticks,
  output reg  [15:0]  first_alarm_tick,
  output reg  [15:0]  cut_tick,
  output reg  [4:0]   final_run_length,
  output reg  [7:0]   flags,
  output reg  [7:0]   first_index,
  output reg  [7:0]   valid_samples,
  output reg          stream_complete,
  output reg          error_valid,
  output reg  [3:0]   error_code,
  output reg  [31:0]  error_byte_index,
  output reg  [31:0]  received_bytes
`ifdef FORMAL
  ,output wire        formal_invariant
`endif
);
  localparam [3:0] ERR_START=4'd1, ERR_STOP=4'd2, ERR_HEADER=4'd3,
                   ERR_FIELDS=4'd4, ERR_ORDER=4'd5, ERR_EXTRA=4'd6;
  localparam [15:0] ABSENT=16'hffff;
  localparam [12:0] LAST_FRAME=13'd5119;

  reg [2:0] header_index;
  reg [3:0] record_offset;
  reg [127:0] record_shift;
  reg [1:0] expected_case_slot;
  reg [4:0] expected_phase;
  reg [1:0] expected_rule;
  reg [3:0] expected_delay_slot;
  reg [12:0] expected_frame_index;

  wire [127:0] assembled={record_shift[119:0],byte_data};
  wire [31:0] field_case=assembled[127:96];
  wire [4:0] field_phase=assembled[92:88];
  wire [1:0] field_rule=assembled[81:80];
  wire [15:0] field_delay16=assembled[79:64];
  wire [8:0] field_delay=assembled[72:64];
  wire [15:0] field_alarm=assembled[63:48];
  wire [15:0] field_cut=assembled[47:32];
  wire [7:0] field_run8=assembled[31:24];
  wire [7:0] field_flags=assembled[23:16];
  wire [7:0] field_index=assembled[15:8];
  wire [7:0] field_samples=assembled[7:0];
  wire field_alarm_present=field_alarm!=ABSENT;
  wire field_cut_present=field_cut!=ABSENT;
  wire [4:0] required_run=(field_rule==2'd1||field_rule==2'd2)?5'd4:5'd1;
  wire [16:0] cut_sum={1'b0,field_alarm}+{1'b0,field_delay16};
  wire [15:0] expected_alarm_tick={3'd0,field_index,5'd0}+{11'd0,field_phase};

  function automatic [7:0] header_byte(input [2:0] index);
    begin
      case(index)
        3'd0: header_byte=8'h50;
        3'd1: header_byte=8'h4c;
        3'd2: header_byte=8'h32;
        3'd3: header_byte=8'h30;
        3'd4: header_byte=8'h76;
        3'd5: header_byte=8'h30;
        3'd6: header_byte=8'h30;
        default: header_byte=8'h31;
      endcase
    end
  endfunction

  function automatic [31:0] expected_case_id(input [1:0] slot);
    begin
      case(slot)
        2'd0: expected_case_id=32'd9;
        2'd1: expected_case_id=32'd171;
        2'd2: expected_case_id=32'd173;
        default: expected_case_id=32'd23248;
      endcase
    end
  endfunction

  function automatic [8:0] expected_delay(input [3:0] slot);
    begin
      case(slot)
        4'd0: expected_delay=9'd0;
        4'd1: expected_delay=9'd8;
        4'd2: expected_delay=9'd16;
        4'd3: expected_delay=9'd24;
        4'd4: expected_delay=9'd32;
        4'd5: expected_delay=9'd48;
        4'd6: expected_delay=9'd64;
        4'd7: expected_delay=9'd96;
        4'd8: expected_delay=9'd128;
        default: expected_delay=9'd256;
      endcase
    end
  endfunction

  wire known_case=field_case==32'd9||field_case==32'd171||
                  field_case==32'd173||field_case==32'd23248;
  wire known_delay=field_delay16==16'd0||field_delay16==16'd8||
    field_delay16==16'd16||field_delay16==16'd24||field_delay16==16'd32||
    field_delay16==16'd48||field_delay16==16'd64||field_delay16==16'd96||
    field_delay16==16'd128||field_delay16==16'd256;
  wire flags_ok=field_flags==((field_alarm_present?8'h05:8'h00)|
                              (field_cut_present?8'h08:8'h00));
  wire alarm_fields_ok=field_alarm_present ?
    (field_alarm==expected_alarm_tick && {1'b0,field_index}+9'd1>=required_run) :
    (field_index==0 && field_run8<required_run);
  wire cut_fields_ok=!field_cut_present ||
    (field_alarm_present && !cut_sum[16] && field_cut==cut_sum[15:0]);
  wire fields_ok=known_case && assembled[95:93]==0 && assembled[87:82]==0 &&
    field_delay16[15:9]==0 && known_delay && field_run8[7:5]==0 &&
    field_run8<=required_run &&
    field_samples>=1 && field_samples<=32 && field_index<field_samples &&
    flags_ok && alarm_fields_ok && cut_fields_ok;
  wire order_ok=field_case==expected_case_id(expected_case_slot) &&
    field_phase==expected_phase && field_rule==expected_rule &&
    field_delay==expected_delay(expected_delay_slot);

`ifdef FORMAL
  assign formal_invariant=header_index<=3'd7 && record_offset<=4'd15 &&
    expected_case_slot<=2'd3 && expected_phase<=5'd31 &&
    expected_rule<=2'd3 && expected_delay_slot<=4'd9 &&
    expected_frame_index<=13'd5119 && frame_index<=13'd5119 &&
    !(record_valid&&error_valid);
`endif

  task automatic lose_sync(input [3:0] code);
    begin
      synced<=0;
      header_index<=0;
      record_offset<=0;
      record_shift<=0;
      expected_case_slot<=0;
      expected_phase<=0;
      expected_rule<=0;
      expected_delay_slot<=0;
      expected_frame_index<=0;
      frame_index<=0;
      error_valid<=1;
      error_code<=code;
      error_byte_index<=received_bytes;
    end
  endtask

  always @(posedge clk) begin
    if(reset) begin
      sync_acquired<=0;
      synced<=0;
      record_valid<=0;
      frame_index<=0;
      case_id<=0;
      phase<=0;
      rule<=0;
      delay_ticks<=0;
      first_alarm_tick<=ABSENT;
      cut_tick<=ABSENT;
      final_run_length<=0;
      flags<=0;
      first_index<=0;
      valid_samples<=0;
      stream_complete<=0;
      error_valid<=0;
      error_code<=0;
      error_byte_index<=0;
      received_bytes<=0;
      header_index<=0;
      record_offset<=0;
      record_shift<=0;
      expected_case_slot<=0;
      expected_phase<=0;
      expected_rule<=0;
      expected_delay_slot<=0;
      expected_frame_index<=0;
    end else begin
      sync_acquired<=0;
      record_valid<=0;
      stream_complete<=0;
      error_valid<=0;
      if(start_error)lose_sync(ERR_START);
      else if(framing_error)lose_sync(ERR_STOP);
      else if(byte_valid) begin
        received_bytes<=received_bytes+1'b1;
        if(!synced) begin
          if(byte_data==header_byte(header_index)) begin
            if(header_index==3'd7) begin
              sync_acquired<=1;
              synced<=1;
              header_index<=0;
              record_offset<=0;
              record_shift<=0;
              expected_case_slot<=0;
              expected_phase<=0;
              expected_rule<=0;
              expected_delay_slot<=0;
              expected_frame_index<=0;
              frame_index<=0;
            end else header_index<=header_index+1'b1;
          end else begin
            if(header_index!=0) begin
              error_valid<=1;
              error_code<=ERR_HEADER;
              error_byte_index<=received_bytes;
            end
            header_index <= (byte_data==8'h50) ? 3'd1 : 3'd0;
          end
        end else begin
          record_shift<=assembled;
          if(record_offset!=4'd15)record_offset<=record_offset+1'b1;
          else begin
            record_offset<=0;
            if(!fields_ok)lose_sync(ERR_FIELDS);
            else if(!order_ok)lose_sync(ERR_ORDER);
            else begin
              record_valid<=1;
              case_id<=field_case;
              phase<=field_phase;
              rule<=field_rule;
              delay_ticks<=field_delay;
              first_alarm_tick<=field_alarm;
              cut_tick<=field_cut;
              final_run_length<=field_run8[4:0];
              flags<=field_flags;
              first_index<=field_index;
              valid_samples<=field_samples;
              frame_index<=expected_frame_index;
              if(expected_frame_index==LAST_FRAME) begin
                stream_complete<=1;
                synced<=0;
              end else begin
                expected_frame_index<=expected_frame_index+1'b1;
                if(expected_delay_slot!=4'd9)expected_delay_slot<=expected_delay_slot+1'b1;
                else begin
                  expected_delay_slot<=0;
                  if(expected_rule!=2'd3)expected_rule<=expected_rule+1'b1;
                  else begin
                    expected_rule<=0;
                    if(expected_phase!=5'd31)expected_phase<=expected_phase+1'b1;
                    else begin
                      expected_phase<=0;
                      expected_case_slot<=expected_case_slot+1'b1;
                    end
                  end
                end
              end
            end
          end
        end
      end
    end
  end
endmodule
`default_nettype wire
