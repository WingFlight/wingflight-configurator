const midRc = 1500;
const maxRc = 2000;

export const RateCurve = function () {
    this.maxAngularVel = null;

    this.constrain = function (value, min, max) {
        return Math.max(min, Math.min(value, max));
    };

    this.rcCommand = function (rcData, rcRate, deadband) {
        const tmp = Math.max(Math.abs(rcData - midRc) - deadband, 0);

        let result = tmp * rcRate;
        if (rcData < midRc) {
            result = -result;
        }

        return result;
    };

    this.drawRateCurve = function (ratesType, rcRate, rcExpo, superExpoActive, deadband, limit, maxAngularVel, context, width, height, opts = {}) {
        const rcRange = opts.rcRange ?? 500;
        const canvasHeightScale = height / (2 * maxAngularVel);
        const canvasWidthScale = rcRange / 500;

        const stepWidth = context.lineWidth;

        context.save();
        context.translate(width / 2, height / 2);

        context.beginPath();
        let rcData = midRc - rcRange;

        const getYPos = (rcPos) => {
            let value = this.rcCommandRawToDegreesPerSecond(rcPos, ratesType, rcRate, rcExpo, superExpoActive, deadband, limit);
            if (opts.maxAngularVel) {
                value = Math.max(Math.min(value, opts.maxAngularVel), -opts.maxAngularVel);
            }
            return value;
        };

        let xPos = -500;
        let yPos = -canvasHeightScale * getYPos(rcData);
        context.moveTo(xPos, yPos);
        rcData = rcData + stepWidth;
        while (rcData <= midRc + rcRange) {
            xPos = (rcData - midRc) / canvasWidthScale;
            yPos = -canvasHeightScale * getYPos(rcData);
            context.lineTo(xPos, yPos);

            rcData = rcData + stepWidth;
        }
        xPos = 500;
        yPos = -canvasHeightScale * getYPos(midRc + rcRange);
        context.lineTo(xPos, yPos);
        context.stroke();

        context.restore();
    };

    this.getWingflightRates = function (rcCommandf, rcCommandfAbs, rcRate, rcExpo) {
        // Cubic expo, shared with the throw path (applyThrowExpo in flight/setpoint.c)
        const expof = rcCommandf * (1 - rcExpo) +
            rcCommandf * rcCommandfAbs * rcCommandfAbs * rcExpo;

        return rcRate * expof;
    };

};

RateCurve.prototype.rcCommandRawToDegreesPerSecond = function (rcData, ratesType, rcRate, rcExpo, superExpoActive, deadband, _limit) {
    let angleRate;

    if (rcRate !== undefined && rcExpo !== undefined) {

        let rcCommandf = this.rcCommand(rcData, 1, deadband);

        rcCommandf = rcCommandf / (500 - deadband);

        const rcCommandfAbs = Math.abs(rcCommandf);

        angleRate = this.getWingflightRates(rcCommandf, rcCommandfAbs, rcRate, rcExpo / 100);
    }

    return angleRate;
};

RateCurve.prototype.getMaxAngularVel = function (ratesType, rcRate, rcExpo, superExpoActive, deadband, limit) {
    return this.rcCommandRawToDegreesPerSecond(maxRc, ratesType, rcRate, rcExpo, superExpoActive, deadband, limit);
};

RateCurve.prototype.setMaxAngularVel = function (value) {
    this.maxAngularVel = Math.ceil(value/200) * 200;
    return this.maxAngularVel;

};

RateCurve.prototype.draw = function (ratesType, rcRate, rcExpo, superExpoActive, deadband, limit, maxAngularVel, context, opts) {
    if (rcRate !== undefined && rcExpo !== undefined) {
        const height = context.canvas.height;
        const width = context.canvas.width;

        this.drawRateCurve(ratesType, rcRate, rcExpo, superExpoActive, deadband, limit, maxAngularVel, context, width, height, opts);
    }
};
