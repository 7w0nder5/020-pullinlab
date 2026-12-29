// Read p q direct_count storage_word_hex in page/address order.
// Independently compare both admission sets at each total clock count.
#include <algorithm>
#include <array>
#include <cstdint>
#include <iomanip>
#include <iostream>

static unsigned product(unsigned x,unsigned y){
    unsigned z=0;
    for(unsigned i=0;i<6;++i)if(y&(1u<<i))z^=x<<i;
    for(int i=10;i>=6;--i)if(z&(1u<<i))z^=67u<<(i-6);
    return z;
}
static unsigned column(unsigned x){
    unsigned t=x,r=1|(x<<1);
    for(unsigned i=2;i<=7;++i){
        t=product(t,x);
        if(i==3)r|=t<<7;
        if(i==5)r|=t<<13;
        if(i==7)r|=(t&1)<<19;
    }
    return r;
}
int main(){
    using U=std::uint64_t;
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    const unsigned points[48]={11,13,14,15,19,21,22,23,25,26,27,28,29,30,31,33,
        35,37,38,39,40,41,42,43,44,45,46,47,0,1,2,3,4,5,6,7,8,9,10,12,16,17,18,20,24,32,34,36};
    std::array<unsigned,48> checks{};
    for(int i=0;i<48;++i)checks[i]=column(points[i]);
    unsigned rows=0,reduced=0;
    U passes=0;
    for(unsigned page=0;page<94;++page)for(unsigned i=0;i<2048;++i){
        unsigned p,q;
        U expected,bits;
        if(!(std::cin>>p>>q>>expected>>std::hex>>bits>>std::dec)||bits>=(U(1)<<48))return 1;
        const unsigned mv=page*256+i%256;
        unsigned check=(i<<7)|((page&63)<<1)|((page>>6)<<18);
        for(unsigned k=0;k<48;++k)if(bits&(U(1)<<k))check^=checks[k];
        if(check)return 2;
        const unsigned a=bits&16383,b=(bits>>14)&16383;
        if(!mv||mv>24000){
            if(a||b||p||q||expected)return 3;
            continue;
        }
        if(!p||!q||!a||!b||a>8254||p>8*q||q>16383||a*q>b*p)return 4;
        U total=0;
        for(unsigned n=1;n<=8254;++n){
            const unsigned before=std::min(16384u,1+(n*q-1)/p);
            const unsigned after=std::min(16384u,1+(n*b-1)/a);
            if(before!=after)return 5;
            const unsigned ways=std::min({64u,n,8255u-n});
            total+=U(ways)*(16384-before);
        }
        if(total!=expected)return 6;
        passes+=total;
        ++rows;
        reduced+=a*q!=b*p;
    }
    std::cin>>std::ws;
    if(!std::cin.eof())return 7;
    std::cout<<rows<<' '<<reduced<<' '<<passes<<' '<<U(rows)*8254<<'\n';
}
