// Inject failures around actual Prisma transactions; never replace DB writes.
export function uncertain(prisma,rollback=false){
  return new Proxy(prisma,{get(target,key){
    if(key==="$transaction")return async(work,options)=>{
      if(rollback)return prisma.$transaction(async tx=>{await work(tx);throw Object.assign(new Error("synthetic acknowledgement loss"),{code:"ECONNRESET"});},options);
      await prisma.$transaction(work,options);throw Object.assign(new Error("synthetic acknowledgement loss"),{code:"ECONNRESET"});
    };
    const value=Reflect.get(target,key,target);return typeof value==="function"?value.bind(target):value;
  }});
}
export function failAfter(prisma,pattern){
  return new Proxy(prisma,{get(target,key){
    if(key==="$transaction")return (work,options)=>prisma.$transaction(tx=>work(new Proxy(tx,{get(inner,method){
      const value=Reflect.get(inner,method,inner);
      if(["$executeRaw","$queryRaw","$executeRawUnsafe","$queryRawUnsafe"].includes(method))return async(strings,...args)=>{
        const result=await value.call(inner,strings,...args),sql=typeof strings==="string"?strings:strings.join("?");
        if(pattern.test(sql))throw Object.assign(new Error("synthetic rollback"),{code:"P2002"});
        return result;
      };
      return typeof value==="function"?value.bind(inner):value;
    }})),options);
    const value=Reflect.get(target,key,target);return typeof value==="function"?value.bind(target):value;
  }});
}
