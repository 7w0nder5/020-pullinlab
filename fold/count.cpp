// Recompute all received words directly from the two ROMs. For a given
// payload only the decoded tag can be the requested address. This accounts
// for every read substitution among the 1422 populated addresses.
#include <array>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>

using Word=std::uint32_t;
using Limits=std::array<int,1422>;
using Row=std::array<int,8>;
using Counts=std::array<Row,1422>;
constexpr int data[14]={3,5,6,7,9,10,11,12,13,14,15,17,18,19};
constexpr int columns[14]={512,256,32,64,2,256,1024,128,8,512,1,4,6,16};

struct Address {
  int tag,value;
};
Address read_word(Word x,bool folded) {
  int syndrome=0;
  bool odd=false;
  for(int p=1;p<=31;p++)if(x&(1u<<(p-1))){
    if(p!=31)syndrome^=p;
    odd=!odd;
  }
  if(!odd&&syndrome)return {-1,-1};
  if(odd){
    if(syndrome==31)return {-1,-1};
    if(syndrome)x^=1u<<(syndrome-1);
  }
  int tag=(x>>19)&2047,value=0;
  for(int i=0;i<14;i++)if(x&(1u<<(data[i]-1))){
    value|=1<<i;
    if(folded)tag^=columns[i];
  }
  return {tag,value};
}

std::array<Word,1422> rom(const char* name){
  std::ifstream f(name);
  std::array<Word,1422> table{};
  for(auto& x:table)if(!(f>>std::hex>>x)||x>0x7fffffff)
    throw std::runtime_error("invalid bounds ROM");
  return table;
}

int main(){
  const auto direct=rom("guard/bounds.hex"),fold=rom("fold/bounds.hex");
  Counts counts{};
  Limits limits{};
  for(int i=0;i<1422;i++){
    auto a=read_word(direct[i],false),b=read_word(fold[i],true);
    if(a.tag!=i||b.tag!=i||a.value!=b.value||a.value>12000)
      throw std::runtime_error("ROM disagrees");
    limits[i]=a.value;
  }
  std::vector<Word> triple,quad;
  for(int i=0;i<29;i++)for(int j=i+1;j<30;j++)for(int k=j+1;k<31;k++){
    const Word m=(1u<<i)|(1u<<j)|(1u<<k);
    triple.push_back(m);
    for(int l=k+1;l<31;l++)quad.push_back(m|(1u<<l));
  }
  if(triple.size()!=4495||quad.size()!=31465)return 2;
  for(int source=0;source<1422;source++){
    for(int mode=0;mode<2;mode++){
      const auto word=mode?fold[source]:direct[source];
      for(int family=0;family<2;family++){
        for(Word mask:(family?quad:triple)){
          const auto x=read_word(word^mask,mode!=0);
          if(x.tag<0||x.tag>=1422||x.value>12000)continue;
          if(mode&&x.tag==source)throw std::runtime_error("unexpected same-address acceptance");
          if(x.value<=limits[x.tag])continue;
          const int offset=mode*4+family*2+int(x.tag!=source);
          counts[x.tag][offset]++;
        }
      }
    }
  }
  std::cout<<"request,limit_mv,direct_3_same,direct_3_other,direct_4_same,direct_4_other,fold_3_same,fold_3_other,fold_4_same,fold_4_other\n";
  for(int i=0;i<1422;i++){
    std::cout<<i<<','<<limits[i];
    for(int n:counts[i])std::cout<<','<<n;
    std::cout<<'\n';
  }
}
