export const PAGE_SIZES=[10,20,30,50,100,200] as const;
export type PageSize=typeof PAGE_SIZES[number];
export function validPageSize(value:unknown):PageSize{return PAGE_SIZES.includes(Number(value) as PageSize)?Number(value) as PageSize:20;}
export function pageInfo(total:number,page:number,size:number){const pages=Math.max(1,Math.ceil(total/size)),current=Math.max(1,Math.min(pages,page));return {pages,current,start:(current-1)*size,end:Math.min(current*size,total)};}
export function pageNumbers(page:number,pages:number):(number|string)[]{if(pages<=5)return Array.from({length:pages},(_,i)=>i+1);const visible=[...new Set([1,pages,...(page<=3?[2,3,4]:page>=pages-2?[pages-3,pages-2,pages-1]:[page-1,page,page+1])])].sort((a,b)=>a-b);const result:(number|string)[]=[];for(let i=0;i<visible.length;i++){if(i&&visible[i]-visible[i-1]>1){if(visible[i]-visible[i-1]===2)result.push(visible[i]-1);else result.push('gap-'+visible[i]);}result.push(visible[i]);}return result;}
