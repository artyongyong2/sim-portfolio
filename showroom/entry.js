for(const root of document.querySelectorAll("[data-showroom]")){
  const button=root.querySelector(".showroom-poster button");
  button.addEventListener("click",async()=>{
    if(button.disabled)return;
    button.disabled=true;
    try{await (await import("./viewer.js")).activate(root);}
    catch(error){root.querySelector("output").textContent="3D 뷰어를 불러올 수 없습니다. "+error.message;}
    finally{button.disabled=false;}
  });
}
