// Embedded in the trusted Blender script. Coordinates are metres, Y up, +Z forward.
export default String.raw`
actorMeshes = {}
actorFinishes = {}
costumeMotion = []

def actor_geometry(style, palette):
    # One shared mesh per moving part and outfit. Colours are overridden per actor.
    groups = {}
    robe = style == 'robe'
    modern = style == 'modern'

    def shell(part, finish, rows, closed=True):
        vertices, faces, slots, indices, caps = groups.setdefault(part, ([], [], [], [], []))
        if finish not in slots: slots.append(finish)
        offset = len(vertices)
        start = len(faces)
        width = len(rows[0])
        for row in rows: vertices.extend(row)
        for level in range(len(rows)-1):
            base = offset + level * width
            for i in range(width if closed else width-1):
                a, b = base+i, base+(i+1)%width
                faces.append((a, a+width, b+width, b))
        if closed:
            caps.extend((len(faces), len(faces)+1))
            faces.append(tuple(range(offset, offset+width)))
            faces.append(tuple(reversed(range(len(vertices)-width, len(vertices)))))
        indices.extend([slots.index(finish)] * (len(faces)-start))

    def loft(part, finish, rings, count=20, folds=0):
        rows = []
        for y, rx, rz, *center in rings:
            z, x = (center+[0,0])[:2]
            row = []
            for i in range(count):
                a = 2*pi*i/count
                radius = 1 + .043*cos(folds*a) if folds else 1
                row.append((x+rx*cos(a)*radius, y, z+rz*sin(a)*radius))
            rows.append(row)
        shell(part, finish, rows)

    def oval(part, finish, center, size, count=12):
        x,y,z = center
        loft(part, finish, [(y+size[1]*sin(a), size[0]*cos(a), size[2]*cos(a), z, x)
                            for a in (-1.53,-1.15,-.78,-.38,0,.38,.78,1.15,1.53)], count)

    # Transport the cross section along each tapered lock, seam or finger.
    def strand(part, finish, points, depth=1):
        path = [Vector(p[:3]) for p in points]
        rows = []
        for i, p in enumerate(path):
            tangent = (path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
            if not i:
                across = tangent.cross(Vector((0,0,1) if abs(tangent.z)<.95 else (0,1,0)))
            across = (across-tangent*across.dot(tangent)).normalized()
            normal = across.cross(tangent)
            rows.append([tuple(p + (across*cos(k*pi/4)+normal*(depth*sin(k*pi/4)))*points[i][3]) for k in range(8)])
        shell(part, finish, rows)

    def contour(rings, y):
        for first,last in zip(rings,rings[1:]):
            if y <= last[0]:
                t = max(0,(y-first[0])/(last[0]-first[0]))
                return tuple(a+(b-a)*t for a,b in zip(first[1:],last[1:]))
        return rings[-1][1:]

    # Shape the face from chin to crown. The brows and lids follow the curve of the temples.
    loft('neck','skin',[(-.076,.093,.067,-.008),(-.048,.073,.052,-.007),(-.015,.054,.045,-.009),
        (.01,.046,.043,-.011),(.04,.044,.042,-.011),(.081,.052,.052,-.009)],32)
    face = [(-.045,.015,.016,.058),(-.041,.031,.037,.042),(-.034,.043,.05,.031),(-.021,.056,.065,.018),
        (-.006,.066,.077,.009),(.018,.076,.087,.001),(.042,.083,.093,-.001),(.054,.084,.092,-.001),(.068,.085,.089,-.002),
        (.087,.085,.094,-.003),(.112,.085,.095,-.004),(.143,.08,.089,-.005),(.166,.069,.077,-.006),
        (.185,.05,.057,-.006),(.197,.025,.031,-.005),(.2,.004,.005,-.004)]
    loft('head','skin',face,48)
    def cheek(x,y):
        w,d,z = contour(face,y)
        return z+d*math.sqrt(max(0,1-(x/w)**2))
    loft('head','skin',[(.019,.005,.004,.09),(.022,.011,.01,.092),(.026,.012,.014,.095),
        (.031,.011,.015,.096),(.035,.01,.014,.096),(.041,.009,.012,.094),(.05,.009,.011,.092),
        (.067,.01,.009,.086),(.081,.014,.008,.084),(.09,.015,.005,.082)],24)
    for sign in (-1,1):
        oval('head','skin',(sign*.011,.026,.095),(.007,.005,.008))
        oval('head','lip',(sign*.009,.023,.102),(.003,.0016,.0016))
        oval('head','skin',(sign*.084,.048,-.003),(.013,.027,.016))
        oval('head','lip',(sign*.095,.049,-.001),(.003,.016,.008))
        strand('head','skin',[(sign*.094,.046,.004,.002),(sign*.096,.062,.005,.003),
            (sign*.094,.069,-.003,.003),(sign*.095,.062,-.012,.002),(sign*.093,.037,-.011,.001)])
        # Curved almond-shaped eyes; colour bands share the same surface depth.
        lids = [[],[]]
        eye = [[] for _ in range(6)]
        for i in range(17):
            u = i/8-1
            x = sign*(.032+.017*u)
            arc = max(.018,1-u*u)
            for j,row in enumerate(eye):
                y = .061+.0012*u+arc*(.0062-.0106*j/5)
                z = cheek(x,y)+.001+arc*(.002+.001*sin(j*pi/5))
                row.append((x,y,z))
                if j in (0,5): lids[j//5].append((x,y,z,.00035+arc*(.0013 if not j else .00085)))
        shell('head','ivory',eye if sign==1 else eye[::-1],False)
        strand('head','hair',lids[0])
        strand('head','skin',lids[1])
        oval('head','ink',(sign*.031,.0626,.0865),(.006,.0053,.0038),16)
        oval('head','ivory',(sign*.031-.0017,.0644,.0902),(.0014,.0014,.0008),8)
        strand('head','hair',[(sign*x,y,cheek(x,y)+.001,r) for x,y,r in [
            (.013,.081,.0012),(.019,.082,.0026),(.029,.084,.0031),(.038,.085,.0028),
            (.046,.085,.0022),(.055,.083,.0016),(.063,.079,.0005)]],.61)
        strand('head','lip',[(0,.001,.088,.0017),(sign*.006,.0025,.088,.0027),
            (sign*.012,.002,.0868,.0021),(sign*.017,.002,.085,.0014),(sign*.022,.003,.082,.0004)],.72)
    oval('head','lip',(0,-.0025,.0868),(.016,.0033,.0027))
    strand('head','ink',[(-.021,.0028,.083,.0003),(-.011,-.0002,.088,.00055),
        (0,-.0005,.0897,.0007),(.011,-.0002,.088,.00055),(.021,.0028,.083,.0003)])

    # The hairline rises over the forehead and wraps down behind both ears.
    def hairline(a,u):
        start = -.31 + sin(a)*.6 + .036*cos(5*a) - .068*max(0,sin(a))**62
        t = start+(1.55-start)*u
        angle = a-.37*cos(a)*sin(u*pi/2)
        ridge = 1+.012*cos(22*a)+.008*sin(13*a)
        return (.093*cos(angle)*cos(t)*ridge,.096+.119*sin(t),-.008+.105*sin(angle)*cos(t)*ridge)
    hairRows = [[hairline(2*pi*i/72,step/15) for i in range(72)] for step in range(16)]
    shell('head','hair',hairRows)
    for s in (-1,1):
        for lane in range(7):
            a = pi/2+s*(.115+.192*lane)
            strand('head','sheen' if lane%3==1 else 'hair',
                [(*hairline(a+.09*s*sin(j*pi/12),j*.075),.0006+.0034*sin(j*pi/12)) for j in range(13)],.72)
        strand('head','hair',[(s*.039,.18,.046,.012),(s*.063,.148,.056,.013),(s*.074,.122,.052,.012),
            (s*.08,.103,.039,.011),(s*.083,.076,.028,.007),(s*.081,.044,.024,.001)],.62)
        if robe:
            strand('head','sheen',[(s*.056,.131,.064,.004),(s*.07,.108,.055,.004),
                (s*.074,.081,.05,.003),(s*.073,.046,.045,.0025),(s*.069,.017,.041,.0016),
                (s*.063,-.011,.046,.0004)],.55)
    if robe:
        loft('head','hair',[(.184,.031,.033,-.035),(.21,.045,.046,-.04),(.237,.05,.049,-.044),
            (.258,.04,.037,-.045),(.268,.019,.022,-.045),(.27,.004,.005,-.045)],24,6)
        loft('head','trim',[(.205,.048,.049,-.04),(.213,.05,.05,-.04),(.218,.05,.051,-.04)],32)
        loft('head','shadow',[(.209,.05,.051,-.04),(.214,.051,.0515,-.04)],32)
        strand('head','trim',[(-.077,.215,-.04,.001),(.069,.234,-.04,.003),(.08,.235,-.04,.005)])
        oval('head','trim',(.079,.235,-.04),(.007,.01,.007))
        oval('head','trim',(0,.212,.012),(.007,.009,.005))
        for lane in range(-2,3):
            x = lane*.017
            strand('locks','hair' if lane%2==0 else 'sheen',[(x*.7,.02,0,.02),
                (x,-.077,-.016,.025),(x*1.38,-.178,-.054,.023),(x*1.26,-.31,-.082,.021),
                (x*.94,-.43,-.089,.016),(x*1.57,-.575+abs(lane)*.034,-.081,.001)],.68)
    else:
        for lane in range(6):
            x = (lane-2.5)*.021
            strand('locks','hair' if lane%3 else 'sheen',[(x*.72,.022,-.066,.013),
                (x-.005,.016,-.021,.019),(x+.009,.001,.01,.017),
                (x+.02,-.021,.027-abs(x)*.4,.013),(x+.029,-.046-abs(x)*.3,.034-abs(x)*.6,.001)],.7)

    loft('hips','trouser',[(-.124,.064,.066),(-.096,.134,.094,-.007),(-.051,.178,.112,-.013),
        (.015,.181,.117,-.01),(.09,.153,.101),(.158,.134,.087)],24)
    torso = [(-.058,.145,.099,0),(-.015,.147,.101,0),(.045,.145,.1,0),(.092,.153,.103,0),
        (.17,.175,.112,.003),(.232,.194,.118,.006),(.268,.207,.119,.005),(.299,.225,.113,.001),
        (.32,.236,.104,0),(.338,.217,.095,0),(.352,.178,.085,0),(.367,.13,.075,-.002),
        (.383,.092,.066,-.003),(.397,.074,.059,-.005),(.414,.062,.054,-.006)]
    def drape(x,y):
        if not robe: return 0
        fade = max(0,1-abs(y-.164)/.174)
        return fade*(.0023*sin(x*91-y*34)+.0017*sin(x*55+y*44)+.0013*cos(x*136-y*19))
    def front(x,y):
        w,d,z = contour(torso,y)
        return z+d*math.sqrt(max(0,1-(x/w)**2))+drape(x,y)
    chest = []
    for i in range(45):
        y = -.058+.472*i/44
        w,d,z = contour(torso,y)
        row = []
        for k in range(64):
            t = k*pi/32
            x = w*cos(t)
            row.append((x,y,z+d*sin(t)+drape(x,y)))
        chest.append(row)
    shell('spine','cloth',chest)
    if robe:
        # All edges of the crossover collar sample the same torso, including the folds.
        # The inner lapel stops beneath the outer one, which runs down to the sash.
        loft('spine','ivory',[(.401,.063,.056,-.005),(.416,.062,.054,-.006),(.422,.058,.051,-.006)],40)
        lapel = [(.253,0,.039),(.281,.015,.04),(.329,.037,.038),
            (.37,.05,.036),(.392,.052,.033),(.406,.047,.031),(.414,.044,.029)]
        for s in (-1,1):
            guide = lapel if s==-1 else [(-.03,-.129,.025),(.018,-.119,.035),
                (.084,-.095,.041),(.17,-.052,.044),(.218,-.021,.041)]+lapel
            for low,high,finish in [(-.5,-.28,'ivory'),(-.28,-.22,'trim'),(-.22,.36,'shadow'),
                                    (.36,.45,'trim'),(.45,.5,'shadow')]:
                rows = []
                for i in range(49):
                    y = .414-(.414-guide[0][0])*i/48
                    center,width = contour(guide,y)
                    row = []
                    for j in range(5):
                        u = low+(high-low)*j/4
                        x = s*(center+width*u)
                        z = front(x,y)+(.005 if s==1 else .0019)+.0014*cos(pi*u)
                        row.append((x,y,z))
                    rows.append(row if s==1 else row[::-1])
                shell('spine',finish,rows,False)
    else:
        loft('spine','shadow',[(.389,.085,.066,-.004),(.407,.071,.059,-.005),(.415,.061,.055,-.006)],32)
    if modern:
        for s in (-1,1):
            strand('spine','shadow',[(s*.072,.386,.041,.017),(s*.09,.334,.099,.026),
                (s*.07,.29,.117,.023),(s*.035,.207,.123,.019),(s*.009,.123,.107,.009)],.35)
            strand('spine','trim',[(s*.122,.104,.06,.006),(s*.059,.064,.094,.005)])
        for y,z in ((.151,.113),(.097,.105),(.043,.101)):
            oval('spine','trim',(0,y,z),(.007,.007,.004))
    loft('hips','shadow',[(.055,.183,.132),(.068,.18,.131),(.107,.167,.122),(.149,.161,.115)],40)
    loft('hips','trim',[(.062,.183,.133),(.068,.182,.132)],40)
    loft('hips','trim',[(.14,.164,.118),(.146,.163,.117)],40)
    oval('hips','trim',(0,.103,.125),(.033,.025,.007),20)
    oval('hips','shadow',(0,.103,.131),(.023,.018,.004),20)
    oval('hips','trim',(0,.103,.134),(.009,.009,.004),16)
    if robe:
        for s in (-1,1):
            strand('sash','trim' if s==1 else 'shadow',[(s*.008,0,.003,.011),(s*.019,-.058,.017,.013),
                (s*.03,-.122,.028,.014),(s*.057,-.21,.049,.015),(s*.064,-.28,.058,.016),
                (s*.06,-.37,.074,.016),(s*.047,-.449,.088,.015),(s*.027,-.51-s*.041,.103,.012)],.18)
    else:
        loft('hem','cloth', [(-.129,.191,.133),(-.119,.191,.133),(-.054,.172,.119),(.007,.151,.107)],32,8)
        loft('hem','shadow',[(-.13,.194,.135),(-.125,.194,.135)],32,8)

    for side,s in (('left',1),('right',-1)):
        arm,forearm,hand = (side+joint for joint in ('Shoulder','Elbow','Wrist'))
        thigh,calf,shoe = (side+joint for joint in ('Hip','Knee','Ankle'))
        upper = [(-.322,.079,.074),(-.281,.086,.081),(-.245,.082,.078),(-.226,.085,.08),
            (-.174,.081,.078),(-.119,.077,.075)] if robe else [
            (-.328,.042,.042),(-.286,.054,.051,-.005),(-.217,.06,.062),(-.157,.069,.071,.004)]
        loft(arm,'cloth',upper+[(-.086,.077,.076),(-.046,.079,.078,0,-s*.004),(-.013,.08,.08,0,-s*.008),
            (.009,.077,.078,0,-s*.012),(.024,.071,.071,0,-s*.018),(.035,.06,.061,0,-s*.024),
            (.044,.047,.05,0,-s*.033),(.05,.028,.033,0,-s*.043),(.053,.009,.012,0,-s*.051)],40,6 if robe else 0)
        if robe:
            loft(forearm,'cloth',[(-.252,.103,.107,-.01,s*.013),(-.229,.113,.111,-.006,s*.014),
                (-.196,.109,.104,-.004,s*.012),(-.12,.092,.088),(-.072,.089,.084),
                (-.042,.081,.078),(-.029,.084,.08),(-.012,.082,.078),(.018,.076,.07),(.04,.065,.061)],48,8)
            loft(forearm,'shadow',[(-.255,.107,.111,-.01,s*.013),(-.23,.115,.114,-.006,s*.014)],48,8)
            loft(forearm,'trim',[(-.255,.108,.112,-.01,s*.013),(-.25,.11,.114,-.009,s*.013)],48,8)
            loft(forearm,'trim',[(-.235,.115,.115,-.007,s*.014),(-.231,.116,.116,-.006,s*.014)],48,8)
            loft(forearm,'ivory',[(-.269,.054,.051),(-.245,.06,.056)],20)
        else:
            loft(forearm,'cloth',[(-.262,.037,.036),(-.229,.04,.04),(-.19,.044,.043),
                (-.145,.049,.048),(-.094,.056,.054),(-.049,.056,.055),(-.008,.053,.052),(.029,.038,.04)])
            loft(forearm,'shadow',[(-.264,.038,.038),(-.253,.042,.041),(-.222,.043,.043)],20)
            loft(forearm,'trim',[(-.231,.044,.044),(-.226,.044,.044)],20)
            strand(arm,'shadow',[(s*.019,.053,.029,.003),(s*.071,.008,.029,.004),
                (s*.074,-.045,.024,.003),(s*.068,-.123,.008,.002)])
        loft(hand,'skin',[(-.088,.017,.033,0,-s*.004),(-.07,.022,.041),(-.036,.024,.037,.003),
            (-.009,.025,.029),(.019,.025,.027)],16)
        for finger,length in enumerate((.074,.082,.076,.058)):
            z = .027-finger*.018
            strand(hand,'skin',[(0,-.069,z,.0096),(-s*.003,-.089,z,.009),(-s*.008,-.082-length*.49,z*1.08,.0085),
                (-s*.019,-.079-length*.81,z*1.13,.0073),(-s*.028,-.078-length,z*1.13,.0052),
                (-s*.032,-.079-length,z*1.13,.001)])
        strand(hand,'skin',[(0,-.028,.017,.016),(-s*.012,-.047,.037,.014),(-s*.028,-.071,.045,.011),
            (-s*.042,-.088,.042,.009),(-s*.048,-.092,.038,.003)])

        loft(thigh,'trouser',[(-.439,.044,.043),(-.396,.057,.054,.004),(-.36,.061,.061,.006),
            (-.281,.074,.073,.006),(-.194,.087,.088,.005),(-.114,.094,.099),(-.06,.096,.1,-.004),
            (.015,.084,.086,-.006),(.062,.045,.053)],24)
        loft(calf,'trouser',[(-.409,.034,.034),(-.354,.04,.044,-.004),(-.294,.045,.048,-.009),
            (-.208,.058,.06,-.016),(-.147,.068,.067,-.015),(-.087,.064,.064,-.008),(-.036,.056,.058),
            (.004,.055,.055,.004),(.038,.046,.045)],20)
        if robe:
            # Split overlapping fluted panels let each leg take a different stride.
            panel = side+'Panel'
            loft(panel,'cloth',[(-.748,.188,.217,-.009,s*.021),(-.697,.183,.211,-.008,s*.02),
                (-.5,.157,.186,0,s*.009),(-.27,.136,.156),(-.086,.119,.136),(.032,.102,.12),
                (.117,.084,.109,0,-s*.018)],40,10)
            loft(panel,'trim',[(-.75,.19,.219,-.009,s*.021),(-.732,.189,.218,-.009,s*.021)],40,10)
            loft(panel,'shadow',[(-.722,.188,.216,-.009,s*.021),(-.717,.188,.216,-.009,s*.021)],40,10)
        else:
            loft(calf,'shadow',[(-.366,.046,.05,-.004),(-.349,.05,.051,-.004),(-.332,.045,.049,-.004)])
            strand(thigh,'shadow',[(s*.091,-.025,.011,.003),(s*.093,-.118,.012,.003),
                (s*.081,-.22,.013,.002),(s*.056,-.39,.011,.002)])
        loft(shoe,'sole',[(-.1,.049,.124,.057),(-.096,.055,.134,.057),(-.083,.056,.136,.057),
            (-.077,.054,.134,.057)],24)
        loft(shoe,'shoe',[(-.082,.055,.132,.056),(-.069,.057,.133,.057),(-.055,.054,.128,.055),
            (-.043,.052,.108,.043),(-.024,.049,.082,.019),(.003,.044,.055,-.005),(.04,.04,.046,-.006)],24)
        loft(shoe,'shadow',[(.026,.044,.051,-.004),(.048,.044,.048,-.004)],20)
        if modern:
            for i in range(3):
                z = .055+.018*i
                y = -.003-.011*i
                strand(shoe,'ivory',[(-.028,y-.011,z,.002), (0,y,z+.003,.0025),(.028,y-.011,z,.002)])

    result = {}
    for part,(vertices,faces,slots,indices,caps) in groups.items():
        data = bpy.data.meshes.new(style+'.'+part)
        data.from_pydata(vertices,[],faces)
        for key in slots: data.materials.append(palette[key])
        data.polygons.foreach_set('material_index',indices)
        data.polygons.foreach_set('use_smooth',[True]*len(faces))
        for index in caps: data.polygons[index].use_smooth = False
        data.update()
        result[part] = (data,slots)
    return result

def detail_actor(root, value, material):
    appearance = value.get('appearance', {})
    style = appearance.get('style','plain')
    hidden = set(value.get('hiddenParts', []))
    parts, extras = {}, {}
    def finish(name, clay, color, roughness=.68, metallic=0):
        tint = rgb(clay) if profile=='detail' else rgb(color) if isinstance(color,str) else color
        key = (name,tint)
        if key not in actorFinishes:
            actorFinishes[key] = configure_material(bpy.data.materials.new(name),tint,1,roughness,metallic if profile=='cinema' else 0)
        return actorFinishes[key]

    hair = appearance.get('hair','#302924')
    cloth = rgb(value['material']['color'])
    palette = {
        'cloth': material if profile=='cinema' else finish('Linen','#e2ded4',cloth),
        'skin': finish('Face','#f2eee6',appearance.get('skin','#cda989'),.53),
        'hair': finish('Hair','#b8b5af',hair,.5),
        'sheen': finish('Hair sheen','#c3c0bb',tuple(min(1,c*1.25+.007) for c in rgb(hair)),.46),
        'ink': finish('Iris','#676462','#251f1a',.23),
        'lip': finish('Lips','#c8bfb6','#95584f',.54),
        'ivory': finish('Ivory','#faf9f5','#f7f2e7',.48),
        'trim': finish('Edging','#c1bcb2',appearance.get('accent','#b7985c'),.39,.28),
        'trouser': finish('Trousers','#d0cdc6',tuple(.36*c+.012 for c in cloth)),
        'shadow': finish('Binding','#aaa7a1',tuple(.19*c+.008 for c in cloth)),
        'shoe': finish('Shoe','#bcb9b2','#322c2b',.49),
        'sole': finish('Sole','#96948f','#17181b')
    }
    if style not in actorMeshes: actorMeshes[style] = actor_geometry(style,palette)
    def attach(parent,name,offset,moving=False):
        obj = empty(name,parent,offset)
        obj.hide_render = parent.hide_render or name in hidden
        if not moving:
            parts[name] = obj
            if name in value.get('pose',{}): obj.rotation_quaternion = quat(value['pose'][name])
        elif not obj.hide_render:
            extras[name] = obj
        if not obj.hide_render:
            data,slots = actorMeshes[style][name]
            model = bpy.data.objects.new(name+'Surface',data)
            scene.collection.objects.link(model)
            model.parent = obj
            for slot,key in zip(model.material_slots,slots):
                slot.link = 'OBJECT'
                slot.material = palette[key]
        return obj

    hips = attach(root,'hips',(0,.95,0))
    spine = attach(hips,'spine',(0,.15,0))
    neck = attach(spine,'neck',(0,.425,0))
    head = attach(neck,'head',(0,.07,0))
    for side,s in (('left',1),('right',-1)):
        arm = attach(spine,side+'Shoulder',(s*.235,.3,0))
        elbow = attach(arm,side+'Elbow',(0,-.3,0))
        attach(elbow,side+'Wrist',(0,-.26,0))
        hip = attach(hips,side+'Hip',(s*.105,-.04,0))
        knee = attach(hip,side+'Knee',(0,-.41,0))
        attach(knee,side+'Ankle',(0,-.4,0))
        if style=='robe' and not hip.hide_render: attach(hips,side+'Panel',hip.location,True)
    if style=='robe':
        attach(hips,'sash',(0,.089,.125),True)
        attach(head,'locks',(0,.165,-.079),True)
    else:
        attach(hips,'hem',(0,.145,0),True)
        attach(head,'locks',(0,.188,.059),True)
    if extras:
        path = next((track['frames'] for track in plan['tracks'] if track['objectId']==value['threeJsonId']
                    and not track.get('joint') and any('position' in key for key in track['frames'])),None)
        phase = sum(map(ord,value['threeJsonId']))*.031
        costumeMotion.append((root,root.location.copy(),path,parts,extras,phase))
    return parts

def update_costume(seconds,frame):
    # Pose-driven follow-through. Sampling the same short time interval also works for isolated stills.
    down = Vector((0,-1,0))
    for root,origin,path,parts,extras,phase in costumeMotion:
        def key(name, pitch, sway, base=None):
            obj = extras.get(name)
            if obj is None: return
            rotation = Quaternion((0,0,1),sway) @ Quaternion((1,0,0),pitch)
            obj.rotation_quaternion = rotation if base is None else rotation @ base
            obj.keyframe_insert('rotation_quaternion',frame=frame)

        def position(time):
            i,j,factor = segment(path,time)
            a,b = (vec(p['position']) if 'position' in p else origin for p in (path[i],path[j]))
            return a.lerp(b,factor)

        velocity = (position(seconds)-position(seconds-.12))/.12 if path else Vector((0,0,0))
        gust = wind*(.58+.26*sin(seconds*2.3+phase)+.16*sin(seconds*4.7+phase*.43))
        air = Vector((gust*2,0,-gust*.8)) - velocity
        hips = root.rotation_quaternion @ parts['hips'].rotation_quaternion
        breeze = hips.inverted() @ air
        left,right = (parts[side+'Hip'].rotation_quaternion @ down for side in ('left','right'))
        stride = left.z-right.z
        sway = .12*math.tanh(breeze.x*.74) + .036*stride
        lift = .11*math.tanh(-breeze.z*.68)
        key('hem',lift*.65+sway*.2,sway*.7)
        key('sash',min(-.018,lift-.038-abs(stride)*.27),sway*1.75)
        for side,s in (('left',1),('right',-1)):
            if side+'Panel' in extras:
                leg = parts[side+'Hip'].rotation_quaternion
                key(side+'Panel',lift*.5+.02*s*gust,sway*.43+s*.012,Quaternion().slerp(leg,.85))
        if 'locks' in extras:
            tilt = parts['spine'].rotation_quaternion @ parts['neck'].rotation_quaternion @ parts['head'].rotation_quaternion
            hairAir = (hips @ tilt).inverted() @ air
            gravity = tilt.inverted() @ down
            swing = .19*math.tanh(hairAir.x*.63) + gravity.x*.36 + .035*stride
            trail = .15*math.tanh(-hairAir.z*.71) - gravity.z*.33 + .027*abs(stride)
            if 'sash' in extras: key('locks',max(-.028,trail),swing)
            else: key('locks',min(.045,trail),swing*.7)
`;
