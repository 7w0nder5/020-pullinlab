// Scan integer RC values through saturation of all three policies.
// Form the duration histogram by counting each (pulse, tail) pair directly.
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <vector>

int main(){
    using U=std::uint64_t;
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    std::vector<unsigned> count(8255,0);
    for(unsigned n=1;n<=8191;++n)
        for(unsigned tail=0;tail<64;++tail)++count[n+tail];
    for(unsigned i=1;i<count.size();++i)count[i]+=count[i-1];
    if(count[8254]!=524224)return 1;
    unsigned a,b,c,d,rows=0;
    while(std::cin>>a>>b>>c>>d){
        if(!b||b>16383||d>16383||a>8*b||c>8*d)return 2;
        if(d){
            if(U(c)*b!=U(a)*d+1||b+d<=16383)return 3;
        }else if(a!=8||b!=1||c!=0)return 4;
        const unsigned w=1024*a/b;
        U direct=0,up=0,down=0,over=0;
        if(!w)return 5;
        const unsigned last=std::min(16383u,((8254u*1024u)+w-1)/w);
        for(unsigned r=1;r<=last;++r){
            const unsigned exact=a*r/b;
            if(d&&exact!=(c*r-1)/d)return 6;
            const unsigned ceiling=w*r/1024;
            const unsigned floor=((w+1)*r-1)/1024;
            if(ceiling>exact||exact>floor)return 7;
            direct+=count[std::min(8254u,exact)];
            up+=count[std::min(8254u,ceiling)];
            down+=count[std::min(8254u,floor)];
            if(floor>8*r)over+=count[std::min(8254u,floor)]-count[std::min(8254u,8*r)];
        }
        const U rest=U(16383-last)*count[8254];
        std::cout<<direct+rest<<' '<<up+rest<<' '<<down-direct-over<<' '<<over<<'\n';
        ++rows;
    }
    return std::cin.eof()&&rows==192000?0:8;
}
