const {test}=require('node:test');
const {harness:javaHarness}=require('./java-json-fixture.cjs');
const harness=(t,name,body)=>javaHarness(t,name,body,['ChatCompletionProtocol.java','ChatCompletionClient.java']);

const fixtures=`
  static JSONObject model(){return new JSONObject().put("baseUrl","https://fixture.invalid/v1").put("modelId","test").put("apiKey","fixture-secret");}
  static JSONArray messages(){return new JSONArray().put(new JSONObject().put("role","user").put("content","hello"));}
  static String answer(){return new JSONObject().put("choices",new JSONArray().put(new JSONObject().put("message",new JSONObject().put("content","complete")))).toString();}
  static class Connection extends HttpURLConnection {
    ByteArrayOutputStream sent=new ByteArrayOutputStream();String body,type="application/json";int status=200;boolean disconnected,failWrite;
    Connection(String body)throws Exception{super(new URL("https://fixture.invalid/v1/chat/completions"));this.body=body;}
    public void connect(){}public boolean usingProxy(){return false;}public void disconnect(){disconnected=true;}
    public OutputStream getOutputStream()throws IOException{if(failWrite)throw new IOException("write failed");return sent;}
    public InputStream getInputStream(){return new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));}
    public InputStream getErrorStream(){return getInputStream();}public int getResponseCode(){return status;}public String getContentType(){return type;}
  }
`;

test('completion setup and HTTP failures release connections and hide model credentials',t=>{
  harness(t,'ClientFailures',`${fixtures}
  public static void main(String[] args)throws Exception{
    Connection writeFailure=new Connection("");writeFailure.failWrite=true;
    java.util.concurrent.atomic.AtomicInteger requests=new java.util.concurrent.atomic.AtomicInteger();
    ChatCompletionClient client=new ChatCompletionClient(url->{requests.incrementAndGet();return writeFailure;},()->{});
    try{client.complete(model(),messages(),null,null);throw new AssertionError();}catch(IllegalStateException expected){}
    check(writeFailure.disconnected&&requests.get()==1);
    Connection rejected=new Connection("denied fixture-secret");rejected.status=403;
    client=new ChatCompletionClient(url->rejected,()->{});
    try{client.complete(model(),messages(),null,null);throw new AssertionError();}catch(IllegalStateException e){check(e.getMessage().contains("HTTP 403")&&!e.getMessage().contains("fixture-secret"));}
    check(rejected.disconnected);
    java.util.concurrent.atomic.AtomicInteger dnsFailures=new java.util.concurrent.atomic.AtomicInteger();
    client=new ChatCompletionClient(url->{throw new java.net.UnknownHostException("fixture.invalid");},dnsFailures::incrementAndGet);
    try{client.reply(model(),messages());throw new AssertionError();}catch(IllegalStateException expected){}check(dnsFailures.get()==1);
    try{ChatCompletionClient.readBody(new ByteArrayInputStream(new byte[100]),20);throw new AssertionError();}catch(IllegalStateException expected){}
    System.out.println("ok");
  }`);
});

test('stream fallback is limited to an explicit rejection before content and reuses the request options',t=>{
  harness(t,'StreamFallback',`${fixtures}
  public static void main(String[] args)throws Exception{
    Connection rejection=new Connection("stream unsupported");rejection.status=422;
    Connection success=new Connection(answer());List<Connection> opened=Arrays.asList(rejection,success);
    java.util.concurrent.atomic.AtomicInteger count=new java.util.concurrent.atomic.AtomicInteger();
    ChatCompletionClient client=new ChatCompletionClient(url->opened.get(count.getAndIncrement()),()->{});
    JSONObject model=model().put("baseUrl","https://api.kimi.com/coding/v1").put("modelId","k3-256k");
    check(client.stream(model,messages(),null,value->{throw new AssertionError("rejected stream must not publish");}).equals(answer()));
    check(count.get()==2&&rejection.disconnected&&success.disconnected);
    JSONObject first=new JSONObject(rejection.sent.toString(StandardCharsets.UTF_8));JSONObject second=new JSONObject(success.sent.toString(StandardCharsets.UTF_8));
    check(first.optBoolean("stream")&&!second.has("stream"));check(first.getInt("max_completion_tokens")==second.getInt("max_completion_tokens"));
    Connection json=new Connection(answer());List<String> visible=new ArrayList<>();
    check(new ChatCompletionClient(url->json,()->{}).stream(model(),messages(),null,visible::add).equals(answer()));
    check(visible.equals(Arrays.asList("complete"))&&json.disconnected);
    System.out.println("ok");
  }`);
});

test('stream failure after visible text never resubmits or returns a successful partial answer',t=>{
  harness(t,'PartialFailure',`${fixtures}
  public static void main(String[] args)throws Exception{
    String event="data:"+new JSONObject().put("choices",new JSONArray().put(new JSONObject().put("delta",new JSONObject().put("content","partial")))).toString()+"\\n\\n";
    Connection broken=new Connection(event){public InputStream getInputStream(){final byte[] bytes=body.getBytes(StandardCharsets.UTF_8);return new InputStream(){int position;public int read()throws IOException{if(position==bytes.length)throw new IOException("stream interrupted");return bytes[position++];}};}};
    broken.type="text/event-stream";java.util.concurrent.atomic.AtomicInteger count=new java.util.concurrent.atomic.AtomicInteger();List<String> visible=new ArrayList<>();
    ChatCompletionClient client=new ChatCompletionClient(url->{count.incrementAndGet();return broken;},()->{});
    try{client.stream(model(),messages(),null,visible::add);throw new AssertionError();}catch(IllegalStateException expected){}
    check(visible.equals(Arrays.asList("partial")));check(count.get()==1&&broken.disconnected);System.out.println("ok");
  }`);
});

test('model discovery parses OpenAI and gateway lists, refuses redirects, and never leaks keys',t=>{
  harness(t,'ModelDiscoveryClient',`${fixtures}
  public static void main(String[] args)throws Exception{
    Connection openai=new Connection(new JSONObject().put("data",new JSONArray()
      .put(new JSONObject().put("id","deepseek-v4-pro"))
      .put(new JSONObject().put("id","deepseek-chat"))
      .put(new JSONObject().put("id","deepseek-chat"))
      .put(new JSONObject().put("id","bad\\nline"))).toString());
    List<String> requested=new ArrayList<>();
    ChatCompletionClient client=new ChatCompletionClient(url->{requested.add(url.toString());return openai;},()->{});
    JSONArray found=client.listModels("https://api.deepseek.com/v1/chat/completions/","sk-topsecret-1234567890");
    check(requested.equals(Arrays.asList("https://api.deepseek.com/v1/models")));
    check(openai.disconnected&&!openai.getInstanceFollowRedirects());
    check(found.length()==2&&found.getString(0).equals("deepseek-chat")&&found.getString(1).equals("deepseek-v4-pro"));

    Connection gemini=new Connection(new JSONObject().put("models",new JSONArray()
      .put(new JSONObject().put("name","models/gemini-3.8-flash"))
      .put("custom-model")).toString());
    JSONArray alt=new ChatCompletionClient(url->gemini,()->{}).listModels("https://gateway.example/v1","key");
    check(alt.length()==2&&alt.getString(0).equals("custom-model")&&alt.getString(1).equals("gemini-3.8-flash"));

    Connection redirect=new Connection("");redirect.status=302;
    try{new ChatCompletionClient(url->redirect,()->{}).listModels("https://api.deepseek.com/v1","sk-secret");throw new AssertionError();}
    catch(IllegalStateException e){check(e.getMessage().contains("重定向")&&!e.getMessage().contains("sk-secret"));}
    check(redirect.disconnected);

    Connection unauthorized=new Connection("invalid sk-secret-value");unauthorized.status=401;
    try{new ChatCompletionClient(url->unauthorized,()->{}).listModels("https://api.deepseek.com/v1","sk-secret-value");throw new AssertionError();}
    catch(IllegalStateException e){check(e.getMessage().contains("401")&&!e.getMessage().contains("sk-secret-value"));}

    Connection notFound=new Connection("not found");notFound.status=404;
    try{new ChatCompletionClient(url->notFound,()->{}).listModels("https://api.deepseek.com/v1","sk-secret");throw new AssertionError();}
    catch(IllegalStateException e){check(e.getMessage().contains("/models"));}

    for(String badUrl:new String[]{"http://public.example/v1","https://user:pass@example.com/v1","https://example.com/v1?k=1"}){
      try{client.listModels(badUrl,"sk-secret");throw new AssertionError(badUrl);}catch(IllegalArgumentException expected){}
    }
    System.out.println("ok");
  }`);
});

test('reasoning effort maps cleanly for DeepSeek, Kimi, DashScope, Zhipu and OpenAI-compatible endpoints',t=>{
  harness(t,'ReasoningEffortMapping',`${fixtures}
  static JSONObject optionsFor(String baseUrl,String modelId,String effort)throws Exception{
    JSONObject req=new JSONObject().put("model",modelId).put("max_tokens",1800).put("temperature",0.2);
    JSONObject m=new JSONObject().put("baseUrl",baseUrl).put("modelId",modelId);
    if(effort!=null)m.put("reasoningEffort",effort);
    ChatCompletionProtocol.applyRequestOptions(req,m);
    return req;
  }
  public static void main(String[] args)throws Exception{
    JSONObject dsAuto=optionsFor("https://api.deepseek.com/v1","deepseek-flash","auto");
    check(dsAuto.optInt("max_tokens")==1800&&dsAuto.has("temperature")&&!dsAuto.has("thinking")&&!dsAuto.has("reasoning_effort"));
    JSONObject dsOff=optionsFor("https://api.deepseek.com/v1","deepseek-v4-pro","off");
    check(dsOff.getJSONObject("thinking").getString("type").equals("disabled"));
    JSONObject dsHigh=optionsFor("https://api.deepseek.com/v1","deepseek-reasoner","high");
    check(dsHigh.getJSONObject("thinking").getString("type").equals("enabled")&&dsHigh.getString("reasoning_effort").equals("high")&&dsHigh.optInt("max_tokens")==8192&&!dsHigh.has("temperature"));
    JSONObject k3Off=optionsFor("https://api.kimi.com/coding/v1","k3-256k","off");
    check(k3Off.getJSONObject("thinking").getString("type").equals("disabled")&&!k3Off.has("reasoning_effort"));
    JSONObject k3High=optionsFor("https://api.kimi.com/coding/v1","k3-256k","high");
    check(k3High.getString("reasoning_effort").equals("high")&&k3High.optInt("max_completion_tokens")==8192);
    JSONObject qwenHigh=optionsFor("https://dashscope.aliyuncs.com/compatible-mode/v1","qwen-plus","medium");
    check(qwenHigh.optBoolean("enable_thinking")&&qwenHigh.optInt("max_tokens")==8192);
    JSONObject zhipuHigh=optionsFor("https://open.bigmodel.cn/api/paas/v4","glm-4.5","high");
    check(zhipuHigh.getJSONObject("thinking").getString("type").equals("enabled"));
    JSONObject openaiOff=optionsFor("https://api.openai.com/v1","o4-mini","off");
    check(openaiOff.getString("reasoning_effort").equals("none"));
    try{ChatCompletionProtocol.normalizeReasoningEffort("turbo");throw new AssertionError();}catch(IllegalArgumentException expected){}
    System.out.println("ok");
  }`);
});
