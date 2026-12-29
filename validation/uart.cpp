// Independent 16x oversampling receiver. Advance every local clock, including
// time spent idle. Reference input is a list of durations between TX edges.
#include <cstdint>
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <vector>

using u8=std::uint8_t;
using u32=std::uint32_t;
using u64=std::uint64_t;

std::vector<u8> load(const char* file){
  std::ifstream input(file,std::ios::binary);
  if(!input)throw std::runtime_error("Missing input");
  return std::vector<u8>(std::istreambuf_iterator<char>(input),{});
}

int main(){
  try{
    const auto durations=load("edges.raw"),expected=load("expected.bin");
    if(durations.size()%4||expected.size()!=81928)throw std::runtime_error("Input length");
    std::vector<u32> events;
    std::vector<int> owner;
    u32 time=0,next=0;
    int n=0;
    for(std::size_t i=0;i<durations.size();i+=2){
      const u32 dt=durations[i]+256u*durations[i+1];
      if(!dt||(time+=dt)>=15000000)throw std::runtime_error("Edge outside trace");
      int slot=-1;
      if(i%4==0&&time>=next){
        slot=n++;
        next=time+120;
      }
      events.push_back(time);
      owner.push_back(slot);
    }
    if(n!=81928)throw std::runtime_error("Byte count");
    std::ofstream out("received.raw",std::ios::binary);
    int ppm,phase;
    while(std::cin>>ppm>>phase){
      if(ppm< -100000||ppm>100000||phase<0||phase>15)throw std::runtime_error("Setting");
      std::vector<int> decoded(n,-1);
      int busy=0,slot=-1,bit=0,value=0,extra=0;
      std::size_t edge=0;
      u64 clock=12000000ull*phase;
      const u64 units=256ull*(1000000+ppm);
      bool high=true;
      for(;clock<15000000ull*units;clock+=192000000){
        const bool previous=high;
        if(edge<events.size()&&clock>=units*events[edge]){
          high=!high;
          edge++;
        }
        if(!busy){
          if(previous&&!high){
            busy=8;
            slot=owner[edge-1];
            value=0;
            bit=0;
          }
        }else if(--busy==0){
          if(!bit&&high)throw std::runtime_error("Short start bit");
          if(bit==9){
            if(slot>=0)decoded[slot]=value+(high?256:0);
            else extra++;
          }else{
            if(bit)value|=int(high)<<(bit-1);
            bit++;
            busy=16;
          }
        }
      }
      int good=0,stop=0,corrupt=0,missed=0,first=-1;
      for(int i=0;i<n;i++){
        const int v=decoded[i];
        out.put(char(v&255));out.put(char(v<0?255:v>>8));
        if(v<0)missed++;
        else if(!(v&256))stop++;
        else if((v&255)!=expected[i])corrupt++;
        else {good++;continue;}
        if(first<0)first=i;
      }
      std::cout<<ppm<<" "<<phase<<" "<<good<<" "<<corrupt<<" "<<stop<<" "
               <<missed<<" "<<extra<<" "<<first<<"\n";
    }
    out.close();
    if(!out)throw std::runtime_error("Output failed");
    return 0;
  }catch(const std::exception& e){
    std::cerr<<e.what()<<"\n";
    return 1;
  }
}

