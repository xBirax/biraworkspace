// Windows considers the offscreen test window occluded. Expose the scenario visibility
// to both JS worlds of the synthetic page without activating a window on the user's desktop.
module.exports=async function fixtureVisibility(wc) {
  const contexts=new Set();
  const onEvent=(_e,method,params)=>{
    if(method==='Runtime.executionContextCreated')contexts.add(params.context.id);
    if(method==='Runtime.executionContextDestroyed')contexts.delete(params.executionContextId);
  };
  wc.debugger.attach('1.3');wc.debugger.on('message',onEvent);
  await wc.debugger.sendCommand('Runtime.enable');
  return async visible=>{
    for(const contextId of contexts)await wc.debugger.sendCommand('Runtime.evaluate',{contextId,
      expression:'Object.defineProperty(document,"hidden",{configurable:true,get:()=>'+(!visible)+'});document.dispatchEvent(new Event("visibilitychange"));void 0'});
  };
};

