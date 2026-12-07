import {handle} from './service.mjs';
export default {fetch(request,env){return new URL(request.url).pathname.startsWith('/api/')?handle(request):env.ASSETS.fetch(request);}};
